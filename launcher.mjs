#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { constants } from "node:fs";
import { access, mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { browserDriver } from "./browser.mjs";

import { WebSocketServer, WebSocket } from "ws";

import { Driver } from "./driver.mjs";
import { GlobalNetwork } from "./global-network.mjs";

const executable =
	process.env.LADYBIRD_WEBDRIVER || browserDriver;
await access(executable, constants.X_OK).catch(() => {
	throw new Error(
		"Install Ladybird with npx playwright-ladybird install or set LADYBIRD_WEBDRIVER.",
	);
});
const profileIndex = process.argv.indexOf("--profile");
if (profileIndex < 0 || !process.argv[profileIndex + 1]) {
	throw new Error("Launch this executable through Playwright.");
}
const profileRoot = process.argv[profileIndex + 1];
const requireValidCertificates = process.argv.includes("--ladybird-require-valid-certificates");
const windowSize = process.argv.find((arg) => arg.startsWith("--ladybird-window-size="));
let viewport;
if (windowSize) {
	const size = /^--ladybird-window-size=([1-9]\d{0,4})x([1-9]\d{0,4})$/.exec(windowSize);
	if (!size) {
		throw new Error("Expected --ladybird-window-size=WIDTHxHEIGHT");
	}
	viewport = { width: Number(size[1]), height: Number(size[2]) };
}
const bodyUrlFlag = "--ladybird-network-body-url=";
const bodyURLs = process.argv
	.filter((arg) => arg.startsWith(bodyUrlFlag))
	.map((arg) => {
		const url = new URL(arg.slice(bodyUrlFlag.length));
		if (
			!["http:", "https:"].includes(url.protocol) ||
			url.username ||
			url.password ||
			url.search ||
			url.hash
		) {
			throw new Error("Use an HTTP(S) origin and path for network body collection");
		}
		return url.href;
	});
// WebDriver appends its own names to XDG_RUNTIME_DIR. Unix socket paths have
// a fixed byte limit on Linux, even when the runner has a deeply nested TMPDIR.
const runtime = await mkdtemp("/tmp/ladybird-");
const drivers = new Set();
const contexts = new Map();
const windowOwners = new Map();
const bootstrap = [];
const globalNetwork = new GlobalNetwork();
let changes = Promise.resolve();
// Native sessions must see the same sequence of browser-wide changes,
// including when one context opens while another installs a route.
function change(operation) {
	const result = changes.then(operation);
	changes = result.catch(() => {});
	return result;
}
let client;
let server;
let first;
let firstClaimed = false;
let closing;

function close() {
	closing ??= (async () => {
		await Promise.allSettled([...drivers].map((driver) => driver.close()));
		client?.terminate();
		server?.close();
		await rm(runtime, { recursive: true, force: true });
	})();
	return closing;
}
process.on("SIGTERM", close);
process.on("SIGINT", close);

function send(message) {
	if (client?.readyState === WebSocket.OPEN) {
		client.send(JSON.stringify(message));
	}
}

function handleEvent(driver, event) {
	const p = event.params;
	const prefix = driver.session.sessionId + "/";
	if (p.realm) {
		p.realm = prefix + encodeURIComponent(p.realm);
		// Playwright tracks the main and utility execution contexts separately.
		// Destroy both logical contexts when Ladybird replaces the document.
		if (event.method === "script.realmDestroyed") {
			send({ ...event, params: { ...p, realm: p.realm + "/utility" } });
		}
	}
	if (p.source?.realm) {
		p.source.realm = prefix + encodeURIComponent(p.source.realm);
	}
	if (p.request?.request) {
		p.request.request = prefix + encodeURIComponent(p.request.request);
	}
	if (p.intercepts) {
		p.intercepts = p.intercepts.map((id) => globalNetwork.id(driver, id));
	}
	if (event.method === "browsingContext.contextCreated") {
		windowOwners.set(p.context, driver);
		if (p.parent === null) {
			driver.pages.add(p.context);
		}
		p.userContext = driver.session.sessionId;
	} else if (event.method === "browsingContext.contextDestroyed") {
		driver.pages.delete(p.context);
		windowOwners.delete(p.context);
	}
	send(event);
}

async function newDriver() {
	const profile = join(profileRoot, randomUUID());
	await mkdir(profile);
	const driver = new Driver(executable, profile, runtime, handleEvent, close, bodyURLs, viewport);
	drivers.add(driver);
	try {
		return await driver.start();
	} catch (error) {
		await driver.close();
		drivers.delete(driver);
		throw error;
	}
}

// Each Playwright context owns an entire Ladybird session with its own profile.
async function createContext(params) {
	if (params.proxy) {
		throw new Error("Per-context proxies are unsupported");
	}
	if (params.acceptInsecureCerts && !requireValidCertificates) {
		throw new Error(
			"Ladybird cannot accept invalid certificates. For a trusted HTTPS site, launch with --ladybird-require-valid-certificates to enforce certificate checks on every context.",
		);
	}
	let driver;
	if (!firstClaimed) {
		firstClaimed = true;
		driver = first;
	} else {
		driver = await newDriver();
		try {
			for (const command of bootstrap) {
				await driver.command(command.method, command.params);
			}
			await globalNetwork.attach(driver);
		} catch (error) {
			await driver.close();
			drivers.delete(driver);
			throw error;
		}
	}
	contexts.set(driver.session.sessionId, driver);
	return { userContext: driver.session.sessionId };
}

async function removeContext(driver) {
	await driver.close();
	// The WebSocket may close before WebDriver sends its final window events.
	for (const context of driver.pages) {
		send({
			type: "event",
			method: "browsingContext.contextDestroyed",
			params: { context, parent: null },
		});
	}
	for (const [id, owner] of windowOwners) {
		if (owner === driver) {
			windowOwners.delete(id);
		}
	}
	contexts.delete(driver.session.sessionId);
	drivers.delete(driver);
	return {};
}

async function dispatch(method, params) {
	if (method === "session.new") {
		return first.session;
	}
	if (method === "browser.close") {
		await close();
		return {};
	}
	if (method === "browser.createUserContext") {
		return change(() => createContext(params));
	}
	if (!params.contexts && !params.userContexts && !params.userContext) {
		if (method === "network.addIntercept") {
			return change(() => globalNetwork.add(drivers, params));
		}
		if (method === "network.setCacheBehavior") {
			return change(() => globalNetwork.setCache(drivers, params));
		}
		if (method === "network.removeIntercept" && globalNetwork.has(params.intercept)) {
			return change(() => globalNetwork.remove(drivers, params.intercept));
		}
	}
	if (!firstClaimed && (method === "session.subscribe" || method === "network.addDataCollector")) {
		const result = await first.command(method, params);
		bootstrap.push({ method, params });
		return result;
	}
	if (params.userContexts?.length > 1 || params.contexts?.length > 1) {
		throw new Error("Commands spanning multiple targets are unsupported");
	}
	const scopedId = params.target?.realm || params.request || params.script || params.intercept;
	const [sessionId, nativeId] = scopedId ? scopedId.split("/") : [];
	const contextId =
		params.userContext || params.userContexts?.[0] || params.partition?.userContext || sessionId;
	const windowId = params.context || params.target?.context || params.contexts?.[0];
	const driver = contextId ? contexts.get(contextId) : windowOwners.get(windowId);
	if (!driver) {
		throw new Error(`Unsupported unscoped Ladybird command: ${method}`);
	}
	if (method === "browser.removeUserContext") {
		return change(() => removeContext(driver));
	}
	if (method === "storage.getCookies") {
		return driver.cookies();
	}
	if (method === "storage.setCookie") {
		return driver.setCookie(params);
	}
	if (method === "input.setFiles") {
		return driver.setFiles(params);
	}
	if (method === "input.performActions") {
		return driver.performActions(params);
	}
	if (method === "browsingContext.handleUserPrompt") {
		return driver.handlePrompt(params);
	}
	if (params.target?.realm) {
		params.target.realm = decodeURIComponent(nativeId);
	}
	if (params.request) {
		params.request = decodeURIComponent(nativeId);
	}
	if (params.script) {
		params.script = decodeURIComponent(nativeId);
	}
	if (params.intercept) {
		params.intercept = decodeURIComponent(nativeId);
	}
	if (params.userContext) {
		params.userContext = "default";
	}
	if (params.userContexts) {
		params.userContexts = ["default"];
	}
	if (params.partition?.userContext) {
		params.partition.userContext = "default";
	}

	// Headless Ladybird has no configurable download manager. Only accept the
	// runner's disabled-download configuration; never promise a downloadable file.
	if (method === "browser.setDownloadBehavior") {
		if (params.downloadBehavior.type === "allowed") {
			throw new Error("Use acceptDownloads: false for Ladybird");
		}
		return {};
	}
	if (method === "browsingContext.create") return driver.createPage(params);
	if (method === "browsingContext.setViewport") return driver.setViewport(params);
	if (method === "emulation.setScreenSettingsOverride") return driver.acceptLayoutScreen(params);
	if (method === "emulation.setScreenOrientationOverride") {
		const { type, natural } = params.screenOrientation;
		if (type !== "landscape-primary" || natural !== "landscape") {
			throw new Error("Ladybird only supports the native headless desktop screen orientation");
		}
		return {};
	}
	if (method === "emulation.setLocaleOverride") {
		const { contexts: windows } = await driver.command("browsingContext.getTree", { maxDepth: 0 });
		const language = await driver.command("script.evaluate", {
			target: { context: windows[0].context },
			expression: "navigator.language",
			awaitPromise: false,
		});
		if (language.result?.value !== params.locale) {
			throw new Error(
				`The installed Ladybird locale is ${language.result?.value}; requested ${params.locale}`,
			);
		}
		return {};
	}
	// The alpha exposes one JS realm. Playwright's injected locator code and
	// user evaluations both execute there. Keep all ordinary protocol errors.
	const utility = params.target?.sandbox === "__playwright_utility_world__";
	if (utility) {
		delete params.target.sandbox;
	}
	const result = await driver.command(method, params);
	if (result?.realm) {
		result.realm =
			driver.session.sessionId +
			"/" +
			encodeURIComponent(result.realm) +
			(utility ? "/utility" : "");
	}
	if (result?.script) {
		result.script = driver.session.sessionId + "/" + encodeURIComponent(result.script);
	}
	if (result?.intercept) {
		result.intercept = driver.session.sessionId + "/" + encodeURIComponent(result.intercept);
	}
	return result;
}

try {
	first = await newDriver();
	const path = "/" + randomUUID();
	server = new WebSocketServer({
		host: "127.0.0.1",
		port: 0,
		path: path + "/session",
		verifyClient: ({ req }) => !client && req.headers.origin === undefined,
	});
	server.on("connection", (peer) => {
		client = peer;
		peer.on("error", close);
		peer.once("close", close);
		peer.on("message", async (raw) => {
			const { id, method, params } = JSON.parse(raw);
			try {
				send({ id, type: "success", result: await dispatch(method, params) });
			} catch (error) {
				send({
					id,
					type: "error",
					error: error.code || "unsupported operation",
					message: error.message,
				});
			}
		});
	});
	await once(server, "listening");
	process.stdout.write(
		`WebDriver BiDi listening on ws://127.0.0.1:${server.address().port}${path}\n`,
	);
} catch (error) {
	await close();
	throw error;
}
