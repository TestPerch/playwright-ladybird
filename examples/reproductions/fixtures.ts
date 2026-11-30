import { once } from "node:events";
import { readFile, readdir } from "node:fs/promises";
import { createServer } from "node:http";
import { extname } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { expect, test as base } from "@playwright/test";

export const pages = new URL("./pages/", import.meta.url);

export const test = base.extend<{}, { origin: string }>({
  origin: [async ({}, use) => {
    const types: Record<string, string> = {
      ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".svg": "image/svg+xml", ".txt": "text/plain",
    };
    const assets = new Map(await Promise.all((await readdir(pages)).map(async name =>
      ["/" + name, await readFile(new URL(name, pages))] as const
    )));
    const server = createServer((request, response) => {
      const path = new URL(request.url!, "http://localhost").pathname;
      const body = assets.get(path);
      response.writeHead(body ? 200 : 404, {
        "Content-Type": types[extname(path)] || "text/plain",
        "Cache-Control": "no-store",
      });
      response.end(body);
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Expected a local TCP port");
      await use(`http://127.0.0.1:${address.port}`);
    } finally {
      server.closeAllConnections();
      await server[Symbol.asyncDispose]();
    }
  }, { scope: "worker" }],
});

// Both projects assert the correct behavior. CI recognizes only the exact
// observed Ladybird result at this assertion. TestPerch receives the real failure.
export function expectObservation<T>(message: string, actual: T, expected: T, known: T) {
  if (test.info().project.name === "Ladybird" && isDeepStrictEqual(actual, known)) {
    test.info().annotations.push({ type: "observed-browser-bug", description: message });
  }
  expect(actual, message).toEqual(expected);
}
