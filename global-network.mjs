import { randomUUID } from "node:crypto";

// Playwright sends context.route() and its cache settings to the whole BiDi
// connection. Each native session has its own intercept identifiers.
export class GlobalNetwork {
	#intercepts = new Map();
	#cache = "default";

	async attach(driver) {
		for (const entry of this.#intercepts.values()) {
			const { intercept } = await driver.command("network.addIntercept", entry.params);
			entry.ids.set(driver, intercept);
		}
		if (this.#cache !== "default") {
			await driver.command("network.setCacheBehavior", { cacheBehavior: this.#cache });
		}
	}

	id(driver, native) {
		for (const [id, entry] of this.#intercepts) {
			if (entry.ids.get(driver) === native) {
				return id;
			}
		}
		return driver.session.sessionId + "/" + encodeURIComponent(native);
	}

	async add(drivers, params) {
		const id = randomUUID();
		const entry = { params, ids: new WeakMap() };
		this.#intercepts.set(id, entry);
		try {
			for (const driver of drivers) {
				const { intercept } = await driver.command("network.addIntercept", params);
				entry.ids.set(driver, intercept);
			}
		} catch (error) {
			await this.remove(drivers, id);
			throw error;
		}
		return { intercept: id };
	}

	has(id) {
		return this.#intercepts.has(id);
	}

	async remove(drivers, id) {
		const entry = this.#intercepts.get(id);
		for (const driver of drivers) {
			const intercept = entry.ids.get(driver);
			if (intercept !== undefined) {
				await driver.command("network.removeIntercept", { intercept });
				entry.ids.delete(driver);
			}
		}
		this.#intercepts.delete(id);
		return {};
	}

	async setCache(drivers, params) {
		if (!["default", "bypass"].includes(params.cacheBehavior)) {
			throw new Error("Unknown cache behavior");
		}
		const updated = [];
		try {
			for (const driver of drivers) {
				await driver.command("network.setCacheBehavior", params);
				updated.push(driver);
			}
		} catch (error) {
			await Promise.all(
				updated.map((driver) =>
					driver.command("network.setCacheBehavior", { cacheBehavior: this.#cache }),
				),
			);
			throw error;
		}
		this.#cache = params.cacheBehavior;
		return {};
	}
}
