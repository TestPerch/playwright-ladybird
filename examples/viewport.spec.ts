import { expect, test, type Page } from "@playwright/test";

function metrics(page: Page) {
  return page.evaluate(() => ({
    width: innerWidth,
    height: innerHeight,
    density: devicePixelRatio,
    portrait: matchMedia("(orientation: portrait)").matches,
    narrow: matchMedia("(max-width: 700px)").matches,
  }));
}

test.describe("high-density desktop", () => {
  test.use({ viewport: { width: 640, height: 680 }, deviceScaleFactor: 2 });

  test("uses the configured viewport for pages and popups and resizes one page", async ({ context, page }) => {
    const initial = { width: 640, height: 680, density: 2, portrait: true, narrow: true };
    await page.goto("data:text/html,<title>Responsive page</title>");
    expect(await metrics(page)).toEqual(initial);
    await page.setViewportSize({ width: 800, height: 500 });
    expect(await metrics(page)).toEqual({ width: 800, height: 500, density: 2, portrait: false, narrow: false });

    const png = await page.screenshot();
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1600, 1000]);
    expect(await metrics(await context.newPage())).toEqual(initial);

    const popup = page.waitForEvent("popup");
    await page.evaluate(() => { window.open("about:blank"); });
    expect(await metrics(await popup)).toEqual(initial);
  });
});

test("uses a smaller viewport on the browser's native screen", async ({ browser }) => {
  const native = await browser.newContext({ viewport: null, acceptDownloads: false });
  const page = await native.newPage();
  const screenSize = await page.evaluate(() => ({ width: screen.width, height: screen.height }));
  await native.close();

  const context = await browser.newContext({
    viewport: { width: 512, height: 384 },
    screen: screenSize,
    acceptDownloads: false,
  });
  try {
    const page = await context.newPage();
    expect(await page.evaluate(() => [innerWidth, innerHeight, screen.width, screen.height]))
      .toEqual([512, 384, screenSize.width, screenSize.height]);
  } finally {
    await context.close();
  }
});
