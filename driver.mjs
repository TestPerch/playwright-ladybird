import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createInterface } from "node:readline";

import { WebSocket } from "ws";

import { Prompts } from "./prompts.mjs";

// Runs in each document. Playwright 1.62's BiDi text helper assigns input.value
// directly. In Ladybird's single realm React sees that setter call and discards
// the subsequent input event. Use the browser's editing operation instead.
function installNativeTextInput() {
	let fallback;
	Object.defineProperty(window, "__pw_bidiInsertText", {
		configurable: true,
		set(helper) {
			fallback = helper;
		},
		get() {
			return (text) => {
				if (!document.execCommand("insertText", false, text)) {
					return fallback(text);
				}
			};
		},
	});
}

export class Driver {
	#process;
	#socket;
	#sessionURL;
	#pending = new Map();
	#sequence = 0;
	#windowCommands = Promise.resolve();
	#cookieWindow;
	#cookieIntercept;
	#cookieOrigin;
	#responseBodies = new Map();
	#responseBytes = 0;
	#mousePositions = new Map();
	#prompts = new Prompts();
	#parents = new Map();
	#eventDelivery = Promise.resolve();
	#viewportDefaults;
	#launchViewport;
	#pairedScreens = new Map();
	closed = false;
	pages = new Set();

	constructor(executable, profile, runtime, onEvent, onFailure, bodyURLs = [], viewport) {
		this.#launchViewport = viewport;
		if (viewport) this.#viewportDefaults = { viewport };
		this.onEvent = onEvent;
		this.onFailure = onFailure;
		// Browser subprocesses only need the desktop runtime, never the reporter key or login.
		const env = { QT_QPA_PLATFORM: "offscreen", XDG_RUNTIME_DIR: runtime };
		if (bodyURLs.length) {
			env.LADYBIRD_TEST_BODY_URLS = bodyURLs.join("\n");
		}
		for (const key of ["PATH", "HOME", "LANG", "LC_ALL", "FONTCONFIG_PATH"]) {
			if (process.env[key]) {
				env[key] = process.env[key];
			}
		}
		this.#process = spawn(
			executable,
			["--listen-address", "127.0.0.1", "--port", "0", "--headless", "--profile-path", profile],
			{ env, stdio: ["ignore", "pipe", "pipe"] },
		);
	}
	async start() {
		const proc = this.#process;
		const timeout = AbortSignal.timeout(20_000);
		const address = await new Promise((resolve, reject) => {
			const readers = [proc.stdout, proc.stderr].map((input) => createInterface({ input }));
			const cleanup = () => {
				proc.off("error", fail);
				proc.off("exit", earlyExit);
				timeout.removeEventListener("abort", expire);
				for (const reader of readers) {
					reader.close();
				}
			};
			const fail = (error) => {
				cleanup();
				reject(error);
			};
			const earlyExit = (code) =>
				fail(new Error(`Ladybird WebDriver exited during startup (${code})`));
			const expire = () => fail(new Error("Timed out waiting for Ladybird WebDriver"));
			proc.once("error", fail);
			proc.once("exit", earlyExit);
			timeout.addEventListener("abort", expire, { once: true });
			for (const reader of readers) {
				reader.on("line", (line) => {
					const match = /^Listening on (127\.0\.0\.1:\d+)$/.exec(line);
					if (match) {
						cleanup();
						resolve(match[1]);
					}
				});
			}
		});
		proc.stderr.resume();
		proc.stdout.resume();
		const response = await fetch(`http://${address}/session`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			signal: timeout,
			body: JSON.stringify({
				capabilities: {
					alwaysMatch: {
						webSocketUrl: true,
						"ladybird:headless": true,
						unhandledPromptBehavior: { default: "ignore" },
					},
				},
			}),
		});
		const { value } = await response.json();
		if (!response.ok || value.capabilities?.browserName !== "ladybird") {
			throw new Error(`Ladybird session creation failed: ${value.error || response.status}`);
		}
		this.session = value;
		this.#sessionURL = `http://${address}/session/${value.sessionId}`;
		const socket = new WebSocket(value.capabilities.webSocketUrl, { handshakeTimeout: 10_000 });
		this.#socket = socket;
		await once(socket, "open");
		socket.on("message", (raw) => {
			const message = JSON.parse(raw);
			if (message.type === "event") {
				if (message.method === "browsingContext.contextCreated") {
					this.#parents.set(message.params.context, message.params.parent);
				}
				if (message.method === "browsingContext.contextDestroyed") {
					this.#mousePositions.delete(message.params.context);
					this.#parents.delete(message.params.context);
					this.#pairedScreens.delete(message.params.context);
				}
				if (
					message.method === "script.message" &&
					message.params.channel === this.#prompts.channel
				) {
					let top = message.params.source.context;
					while (this.#parents.get(top)) {
						top = this.#parents.get(top);
					}
					void this.#withWindow(() =>
						this.#prompts.opened(
							message.params,
							top,
							this.#classic.bind(this),
							this.#emit.bind(this),
						),
					).catch(() => {
						if (!this.closed && this.pages.has(top)) {
							this.onFailure();
						}
					});
					return;
				}
				if (message.params.context === this.#cookieWindow) {
					if (message.method === "network.beforeRequestSent" && message.params.isBlocked) {
						this.command("network.provideResponse", {
							request: message.params.request.request,
							statusCode: 200,
							headers: [
								{ name: "Content-Type", value: { type: "string", value: "text/html" } },
								{ name: "Cache-Control", value: { type: "string", value: "no-store" } },
							],
							body: { type: "string", value: "<!doctype html>" },
						}).catch(() => this.onFailure());
					}
					return;
				}
				if (message.method === "network.beforeRequestSent") {
					this.#forgetResponse(message.params.request.request);
				}
				if (
					message.method === "network.responseCompleted" &&
					typeof message.params["ladybird:responseBody"] === "string"
				) {
					const data = message.params["ladybird:responseBody"];
					delete message.params["ladybird:responseBody"];
					this.#responseBodies.set(message.params.request.request, data);
					this.#responseBytes += data.length;
					while (this.#responseBytes > 100_000_000 || this.#responseBodies.size > 512) {
						this.#forgetResponse(this.#responseBodies.keys().next().value);
					}
				}
				// Stock Ladybird applies a user-context resize only to existing windows.
				// Size each new page or popup before exposing it and its queued events.
				const defaults = this.#viewportDefaults;
				const newPage =
					message.method === "browsingContext.contextCreated" && message.params.parent === null;
				this.#eventDelivery = this.#eventDelivery.then(async () => {
					if (newPage && defaults) {
						try {
							await this.command("browsingContext.setViewport", {
								context: message.params.context,
								...defaults,
							});
						} catch (error) {
							if (error.code !== "no such frame") throw error;
						}
					}
					this.onEvent(this, message);
				});
				this.#eventDelivery.catch(this.onFailure);
				return;
			}
			const pending = this.#pending.get(message.id);
			if (!pending) {
				return;
			}
			this.#pending.delete(message.id);
			if (message.type === "error") {
				pending.reject(Object.assign(new Error(message.message), { code: message.error }));
			} else {
				pending.resolve(message.result);
			}
		});
		socket.on("error", () => socket.terminate());
		socket.once("close", () => {
			const error = new Error("Ladybird disconnected");
			for (const pending of this.#pending.values()) {
				pending.reject(error);
			}
			this.#pending.clear();
			if (!this.closed) {
				this.onFailure(error);
			}
		});
		// WebDriver starts with a blank window. Playwright creates its own windows for tests.
		const { contexts } = await this.command("browsingContext.getTree", { maxDepth: 0 });
		this.#cookieWindow = contexts[0].context;
		await this.command("script.addPreloadScript", {
			functionDeclaration: installNativeTextInput.toString(),
		});
		await this.#prompts.install(this);
		return this;
	}
	#emit(method, params) {
		this.onEvent(this, { type: "event", method, params });
	}
	handlePrompt(params) {
		return this.#withWindow(() =>
			this.#prompts.handle(params, this.#classic.bind(this), this.#emit.bind(this)),
		);
	}
	#forgetResponse(request) {
		const previous = this.#responseBodies.get(request);
		if (previous !== undefined) {
			this.#responseBytes -= previous.length;
			this.#responseBodies.delete(request);
		}
	}
	command(method, params) {
		if (method === "input.releaseActions") {
			this.#mousePositions.delete(params.context);
		}
		if (
			method === "network.getData" &&
			params.dataType === "response" &&
			!params.collector &&
			!params.disown
		) {
			const data = this.#responseBodies.get(params.request);
			if (data !== undefined) {
				return Promise.resolve({ bytes: { type: "base64", value: data } });
			}
		}
		return new Promise((resolve, reject) => {
			const id = ++this.#sequence;
			this.#pending.set(id, { resolve, reject });
			this.#socket.send(JSON.stringify({ id, method, params }), (error) => {
				if (error) {
					this.#pending.delete(id);
					reject(error);
				}
			});
		});
	}
	async createPage(params) {
		const result = await this.command("browsingContext.create", params);
		// Playwright looks up the new page immediately on receiving this reply.
		await this.#eventDelivery;
		return result;
	}
	async setViewport(params) {
		// Playwright 1.62 sends the viewport, orientation, and screen commands
		// together, in that order. Match only its implicit screen to the layout.
		// Preserve the explicit window-size launch option for newly opened pages.
		const viewport =
			params.userContexts && this.#launchViewport ? this.#launchViewport : params.viewport;
		const resized = this.command("browsingContext.setViewport", { ...params, viewport });
		this.#pairedScreens.set(params.context ?? "default", { viewport: params.viewport, resized });
		const result = await resized;
		if (params.userContexts) {
			this.#viewportDefaults = { viewport, devicePixelRatio: params.devicePixelRatio };
		}
		return result;
	}
	async acceptLayoutScreen(params) {
		const scope = params.contexts?.[0] ?? "default";
		const request = this.#pairedScreens.get(scope);
		this.#pairedScreens.delete(scope);
		const size = params.screenArea;
		if (size && request?.viewport) {
			if (size.width === request.viewport.width && size.height === request.viewport.height) return {};
			// A separate screen size can be honored if the real screen already
			// matches. Apply the DPR first because Screen returns CSS pixels.
			await request.resized;
			const { result } = await this.command("script.evaluate", {
				target: { context: params.contexts?.[0] ?? this.#cookieWindow },
				expression: "({ width: screen.width, height: screen.height })",
				awaitPromise: false,
			});
			if (result?.type === "object") {
				const screen = new Map(result.value);
				if (screen.get("width")?.value === size.width && screen.get("height")?.value === size.height) return {};
			}
		}
		throw new Error("Ladybird supports a layout viewport but cannot emulate a separate screen size");
	}
	async #focusedFrame(context) {
		// Follow only direct child WindowProxy references returned by the browser.
		// A frame may be inside an open shadow tree or belong to another origin.
		while ([...this.#parents.values()].includes(context)) {
			const { result } = await this.command("script.evaluate", {
				target: { context },
				expression: `(() => {
					let el = document.activeElement;
					while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
					return el instanceof HTMLIFrameElement || el instanceof HTMLFrameElement ? el.contentWindow : null;
				})()`,
				awaitPromise: false,
			});
			const child = result?.type === "window" && result.value.context;
			if (!child || this.#parents.get(child) !== context) break;
			context = child;
		}
		return context;
	}
	async performActions(params) {
		const [source] = params.actions;
		if (params.actions.length === 1 && source?.id === "pw_keyboard" && source.type === "key") {
			const context = await this.#focusedFrame(params.context);
			return this.command("input.performActions", { ...params, context });
		}
		if (params.actions.length !== 1 || source?.id !== "pw_mouse" || source.actions.length !== 1) {
			return this.command("input.performActions", params);
		}
		const [action] = source.actions;
		const last = this.#mousePositions.get(params.context) || { x: 0, y: 0, down: false };
		const next = { ...last };
		if (action.type === "pointerMove" && (!action.origin || action.origin === "viewport")) {
			next.x = action.x;
			next.y = action.y;
			// Ladybird starts native HTML dragging on the first move past its
			// threshold. Give it a subsequent move over the destination before up.
			if (last.down && Math.hypot(next.x - last.x, next.y - last.y) > 4) {
				const mid = {
					...action,
					x: Math.round((last.x + next.x) / 2),
					y: Math.round((last.y + next.y) / 2),
				};
				params = { ...params, actions: [{ ...source, actions: [mid, action] }] };
			}
		} else if (
			action.button === 0 &&
			(action.type === "pointerDown" || action.type === "pointerUp")
		) {
			next.down = action.type === "pointerDown";
		}
		const result = await this.command("input.performActions", params);
		this.#mousePositions.set(params.context, next);
		return result;
	}
	async #classic(method, path, body) {
		const response = await fetch(this.#sessionURL + path, {
			method,
			headers: { "content-type": "application/json" },
			body: body === undefined ? undefined : JSON.stringify(body),
			signal: AbortSignal.timeout(5000),
		});
		const { value } = await response.json();
		if (!response.ok || value?.error) {
			throw Object.assign(new Error(value?.message || "WebDriver request failed"), {
				code: value?.error,
			});
		}
		return value;
	}
	// Classic WebDriver has one selected window per session.
	#withWindow(operation) {
		const result = this.#windowCommands.then(operation);
		this.#windowCommands = result.catch(() => {});
		return result;
	}
	async #selectFileInput(context, element) {
		const prepare = async (id) => {
			try {
				const response = await this.command("script.callFunction", {
					target: { context: id },
					this: element,
					functionDeclaration: `function () {
						if (this.ownerDocument !== document || !(this instanceof HTMLInputElement) || this.type !== "file")
							return false;
						if (this.multiple && this.files.length)
							this.value = "";
						return true;
					}`,
					awaitPromise: false,
				});
				return response.result?.value === true;
			} catch (error) {
				if (error.code !== "no such node" && error.code !== "stale element reference") {
					throw error;
				}
				return false;
			}
		};
		if (await prepare(context)) {
			return;
		}
		// Playwright supplies the top-level context even when the input is in an
		// iframe. Locate the owning document before switching the classic driver.
		const { contexts } = await this.command("browsingContext.getTree", { root: context });
		const stack = [{ node: contexts[0], path: [] }];
		while (stack.length) {
			const { node, path } = stack.pop();
			for (const child of node.children || []) {
				const next = [...path, [node.context, child.context]];
				if (await prepare(child.context)) {
					for (const [parent, frame] of next) {
						const { nodes } = await this.command("browsingContext.locateNodes", {
							context: parent,
							locator: { type: "context", value: { context: frame } },
						});
						await this.#classic("POST", "/frame", {
							id: { "element-6066-11e4-a52e-4f735466cecf": nodes[0].sharedId },
						});
					}
					return;
				}
				stack.push({ node: child, path: next });
			}
		}
		throw new Error("Expected a file input in this window");
	}
	setFiles({ context, element, files }) {
		if (files.some((file) => /[\r\n]/.test(file))) {
			throw new Error("Classic WebDriver cannot represent a file path containing a newline");
		}
		return this.#withWindow(async () => {
			await this.#classic("POST", "/window", { handle: context });
			// Classic WebDriver appends to a multiple input. Playwright replaces the
			// selection. Clearing the value here keeps the native upload's single
			// input/change event pair, including for hidden file inputs.
			await this.#selectFileInput(context, element);
			await this.#classic("POST", `/element/${encodeURIComponent(element.sharedId)}/value`, {
				text: files.join("\n"),
			});
			return {};
		});
	}
	setCookie({ cookie, partition }) {
		if (partition?.sourceOrigin || cookie.value.type !== "string") {
			throw new Error("Ladybird supports unpartitioned text cookies");
		}
		const domain = cookie.domain.replace(/^\./, "").toLowerCase();
		const origin = new URL(`https://${domain}`);
		if (origin.hostname !== domain || origin.origin + "/" !== origin.href) {
			throw new Error("Invalid cookie domain");
		}
		return this.#withWindow(async () => {
			if (!this.#cookieIntercept) {
				// Never visit the real site to populate its cookies. Only this private window
				// receives synthetic documents, including for HTTP-only and secure cookies.
				await this.command("session.subscribe", {
					events: ["network.beforeRequestSent"],
					contexts: [this.#cookieWindow],
				});
				this.#cookieIntercept = await this.command("network.addIntercept", {
					phases: ["beforeRequestSent"],
					contexts: [this.#cookieWindow],
				});
			}
			if (this.#cookieOrigin !== origin.origin) {
				await this.command("browsingContext.navigate", {
					context: this.#cookieWindow,
					url: new URL(randomUUID(), origin).href,
					wait: "complete",
				});
				this.#cookieOrigin = origin.origin;
			}
			await this.#classic("POST", "/window", { handle: this.#cookieWindow });
			const activeUrl = await this.#classic("GET", "/url");
			if (new URL(activeUrl).origin !== origin.origin) {
				throw new Error("The cookie document changed origin");
			}
			await this.#classic("POST", "/cookie", {
				cookie: {
					...cookie,
					value: cookie.value.value,
					domain: cookie.domain.startsWith(".") ? domain : undefined,
				},
			});
			return { partitionKey: { userContext: this.session.sessionId } };
		});
	}
	cookies() {
		return this.#withWindow(async () => {
			const { contexts } = await this.command("browsingContext.getTree", { maxDepth: 0 });
			const cookies = new Map();
			for (const page of contexts) {
				if (!/^https?:/.test(page.url)) {
					continue;
				}
				await this.#classic("POST", "/window", { handle: page.context });
				for (const cookie of await this.#classic("GET", "/cookie")) {
					const key = JSON.stringify([cookie.domain, cookie.path, cookie.name]);
					cookies.set(key, {
						...cookie,
						value: { type: "string", value: cookie.value },
						sameSite: cookie.sameSite?.toLowerCase(),
					});
				}
			}
			return { cookies: [...cookies.values()] };
		});
	}
	async close() {
		if (this.closed) {
			return;
		}
		this.closed = true;
		try {
			if (this.#sessionURL) {
				await fetch(this.#sessionURL, { method: "DELETE", signal: AbortSignal.timeout(2500) });
			}
		} catch {
			// The process may already have exited.
		} finally {
			this.#socket?.terminate();
			this.#process.kill();
		}
	}
}
