import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

// The alpha exposes native modal dialogs to classic WebDriver only. Announce
// the kind before the native call blocks JS. Read the message from WebDriver
// and leave the actual decision and return value to the browser.
function observePrompts(notify) {
	for (const name of ["alert", "confirm", "prompt"]) {
		const native = window[name];
		window[name] = function (...args) {
			const defaultValue = name === "prompt" && args[1] !== undefined ? String(args[1]) : "";
			if (name === "prompt" && args.length > 1) {
				args[1] = defaultValue;
			}
			notify(JSON.stringify([name, defaultValue]));
			return native.apply(this, args);
		};
	}
}

export class Prompts {
	channel = randomUUID();
	#open = new Map();

	async install(driver) {
		await driver.command("script.addPreloadScript", {
			functionDeclaration: observePrompts.toString(),
			arguments: [{ type: "channel", value: { channel: this.channel } }],
		});
	}

	async opened(params, top, classic, emit) {
		if (params.data.type !== "string") {
			return;
		}
		const [type, defaultValue] = JSON.parse(params.data.value);
		if (!["alert", "confirm", "prompt"].includes(type)) {
			return;
		}
		const context = params.source.context;
		await classic("POST", "/window", { handle: top });
		// The channel message can arrive just before the browser opens the dialog.
		for (let attempt = 0; attempt < 40; attempt++) {
			try {
				const message = await classic("GET", "/alert/text");
				this.#open.set(context, { type, top });
				emit("browsingContext.userPromptOpened", {
					context,
					type,
					message,
					defaultValue,
					handler: "ignore",
				});
				return;
			} catch (error) {
				if (error.code !== "no such alert") {
					throw error;
				}
				await delay(25);
			}
		}
	}

	async handle({ context, accept, userText }, classic, emit) {
		const prompt = this.#open.get(context);
		if (!prompt) {
			throw new Error("No open Ladybird dialog in this context");
		}
		await classic("POST", "/window", { handle: prompt.top });
		if (prompt.type === "prompt" && accept && userText !== undefined) {
			await classic("POST", "/alert/text", { text: userText });
		}
		await classic("POST", accept ? "/alert/accept" : "/alert/dismiss", {});
		this.#open.delete(context);
		emit("browsingContext.userPromptClosed", {
			context,
			type: prompt.type,
			accepted: accept,
			userText,
		});
		return {};
	}
}
