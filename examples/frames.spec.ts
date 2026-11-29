import { once } from "node:events";
import { createServer } from "node:http";
import { expect, test } from "@playwright/test";

test("types in cross-site frames and returns keyboard focus to the parent", async ({ page }) => {
  const field = '<input aria-label="Name" onkeydown="this.dataset.trusted = event.isTrusted">';
  const server = createServer((req, res) => {
    res.setHeader("content-type", "text/html");
    const frame = (path: string) => `<iframe src="http://localhost:${port}/${path}"></iframe>`;
    if (req.url === "/") res.end(field + frame("a") + frame("b"));
    else if (req.url === "/b") res.end('<h1 contenteditable="true"></h1>');
    else res.end(field);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a local TCP port");
  const port = address.port;
  try {
    await page.goto(`http://127.0.0.1:${port}/`);
    const frames = page.locator("iframe");
    const first = frames.first().contentFrame().getByRole("textbox");
    const heading = frames.last().contentFrame().getByRole("heading");
    await first.pressSequentially("abc");
    await first.press("Backspace");
    await first.press("Shift+ArrowLeft");
    await page.keyboard.type("z");
    await expect(first).toHaveValue("az");
    await expect(first).toHaveAttribute("data-trusted", "true");

    await page.keyboard.down("Shift");
    await heading.focus();
    await page.keyboard.press("KeyA");
    await page.keyboard.up("Shift");
    await page.keyboard.insertText("✓");
    await expect(heading).toHaveText("A✓");
    await expect(first).toHaveValue("az");
    await frames.last().evaluate(frame => frame.remove());
    const parent = page.getByRole("textbox");
    await parent.pressSequentially("parent");
    await expect(parent).toHaveValue("parent");
    await expect(first).toHaveValue("az");
  } finally {
    server.closeAllConnections();
    await server[Symbol.asyncDispose]();
  }
});
