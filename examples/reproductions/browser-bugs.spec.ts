import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { errors, expect } from "@playwright/test";
import { expectObservation, pages, test } from "./fixtures";

test.use({ trace: "retain-on-failure", screenshot: "only-on-failure" });

test.describe("Browser reproductions", { tag: "@browser-bug" }, () => {
  test("clicking direct text targets its display: contents button", async ({ page, origin }) => {
    await page.goto(origin + "/boxless-button.html");
    const point = await page.getByRole("button").evaluate(button => {
      const range = document.createRange();
      range.selectNodeContents(button);
      const rect = range.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    });
    await page.mouse.click(point.x, point.y);
    expectObservation("The trusted click should reach the button",
      await page.locator("output").textContent(), "button, trusted=true", "body, trusted=true");
  });

  test("a new modal remains visible after unrelated DOM updates", async ({ page, origin }) => {
    await page.goto(origin + "/dialog-after-dom-updates.html");
    const output = page.locator("output");
    await expect(output).toContainText("→");
    expectObservation("Both open dialogs should have block display",
      await output.textContent(), "block → block", "block → none");
  });

  test("point queries return the modal dialog over its backdrop", async ({ page, origin }) => {
    await page.goto(origin + "/modal-backdrop.html");
    expectObservation("Both point queries should identify the open dialog",
      await page.locator("pre").textContent(),
      "button button\ndialog dialog\nbutton button", "button button\nbutton button\nbutton button");
  });

  test("Control+End moves the caret beyond an editable table", async ({ page, origin }) => {
    await page.goto(origin + "/control-end-in-table.html");
    await expect(page.locator("output")).toContainText("in cell");
    await page.keyboard.press("Control+End");
    const caret = await page.evaluate(() => {
      const selection = getSelection()!;
      return [selection.focusNode?.parentElement?.id, selection.focusOffset];
    });
    expectObservation("The caret should reach the final paragraph", caret, ["after", 5], ["first", 3]);
  });

  test("refocusing a date field allows the entire date to be replaced", async ({ page, origin }) => {
    await page.goto(origin + "/refocus-date.html");
    const date = page.getByLabel("Date");
    await date.focus();
    await date.pressSequentially("04/04/2024");
    await expect(date).toHaveValue("2024-04-04");
    await page.getByRole("button").focus();
    await date.focus();
    await date.pressSequentially("01/01/2020");
    expectObservation("Retyping the date should replace month, day and year",
      await date.inputValue(), "2020-01-01", "2020-04-04");
  });

  test("a selected SVG retains its media type and displays a preview", async ({ page, origin }) => {
    await page.goto(origin + "/selected-svg.html");
    await page.getByLabel("Choose an SVG").setInputFiles(fileURLToPath(new URL("icon.svg", pages)));
    const output = page.locator("output");
    await expect(output).toContainText("×");
    expectObservation("The selected file should decode as an 8 by 8 SVG",
      await output.textContent(), "image/svg+xml 8×8", "text/plain 0×0");
  });

  test("a full-page screenshot paints the square below the viewport", async ({ page, origin }, info) => {
    await page.goto(origin + "/full-page.html");
    const screenshot = await page.screenshot({ fullPage: true, scale: "css" });
    await info.attach("Full-page capture", { body: screenshot, contentType: "image/png" });
    const pixels = await page.evaluate(async base64 => {
      const image = new Image();
      image.src = "data:image/png;base64," + base64;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(image, 0, 0);
      const pixel = (y: number) => [...ctx.getImageData(8, y, 1, 1).data];
      return { top: pixel(8), below: pixel(innerHeight + 16), extraHeight: canvas.height - innerHeight };
    }, screenshot.toString("base64"));
    expect(pixels.extraHeight).toBe(64);
    expect(pixels.top).toEqual([255, 255, 255, 255]);
    expectObservation("The offscreen marker should be lime", pixels.below, [0, 255, 0, 255], [0, 0, 0, 255]);
  });

  test("a key reaches an input nested two cross-site frames deep", async ({ page, origin }) => {
    await page.goto(origin + "/frames.html?depth=2&cross");
    const middle = page.frameLocator("iframe");
    const child = middle.getByRole("textbox");
    await child.press("x");
    await expect(child).toHaveValue("x");
    const inner = middle.frameLocator("iframe").getByRole("textbox");
    await inner.focus();
    expect(await inner.evaluate(input => input === document.activeElement)).toBe(true);
    await page.keyboard.press("x");
    expectObservation("The nested input should receive a trusted keydown and the letter x",
      [await inner.inputValue(), await inner.getAttribute("data-trusted")], ["x", "true"], ["", null]);
  });

  test("the page reports a completed fetch from a dedicated worker", async ({ page, origin }) => {
    await page.goto(origin + "/worker-fetch.html");
    const windowResponse = page.waitForResponse(origin + "/message.txt?from=window");
    const workerResponse = page.waitForResponse(origin + "/message.txt?from=worker", { timeout: 5000 })
      .then(response => response.status(), error => {
        if (error instanceof errors.TimeoutError) return "missing";
        throw error;
      });
    await page.getByRole("button").click();
    expect((await windowResponse).status()).toBe(200);
    await expect(page.locator("output")).toHaveText("Hello / Hello");
    expectObservation("Playwright should observe the worker's successful HTTP response",
      await workerResponse, 200, "missing");
  });

  test("a loaded cross-site iframe lets the page reach network idle", async ({ page, origin }) => {
    const child = page.frameLocator("iframe").getByRole("textbox");
    await page.goto(origin + "/frames.html?depth=1");
    await expect(child).toBeVisible();
    await page.waitForLoadState("networkidle");
    const finished = new Set<string>();
    page.on("requestfinished", request => finished.add(request.url()));
    await page.goto(origin + "/frames.html?depth=1&cross");
    await expect(child).toBeVisible();
    const url = await child.evaluate(() => location.href);
    const idle = await page.waitForLoadState("networkidle", { timeout: 5000 }).then(() => true, error => {
      if (error instanceof errors.TimeoutError) return false;
      throw error;
    });
    expectObservation("The loaded frame request should finish and allow network idle",
      { finished: finished.has(url), idle }, { finished: true, idle: true }, { finished: false, idle: false });
  });

  test("reloading a fulfilled document commits the new response", async ({ page, origin }) => {
    const document = await readFile(new URL("reload.html", pages), "utf8");
    const url = origin + "/reload.html";
    let requests = 0;
    await page.route(url, route => route.fulfill({
      contentType: "text/html", body: document.replace("GENERATION", String(++requests)),
    }));
    await page.goto(url);
    const output = page.locator("output");
    await expect(output).toHaveText("1");
    const navigation = await page.reload({ timeout: 5000 }).then(() => "committed", error => {
      if (error instanceof Error && /Navigation was canceled/i.test(error.message)) return "canceled";
      throw error;
    });
    expect(requests).toBe(2);
    expectObservation("The new document should show the second response",
      [navigation, await output.textContent()], ["committed", "2"], ["canceled", "1"]);
  });
});
