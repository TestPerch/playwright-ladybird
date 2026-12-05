<a href="https://testperch.com/"><img src="https://raw.githubusercontent.com/TestPerch/playwright-ladybird/5361cba9821db9c249954bfdcb3fe4799c6df6be/.github/assets/testperch-logo.png" alt="TestPerch home" width="208"></a>

<sub>Reporting powered by TestPerch, <a href="https://testperch.com/">a hosted Playwright reporter</a> that actually saves you money.</sub>

# Playwright on Ladybird

Run the same Playwright spec in Chromium and the official Ladybird browser on Linux x64.

**[Compare the latest Chromium and Ladybird runs on TestPerch](https://testperch.com/share/testperch/ladybird-playwright/runs)** or browse [individual test histories](https://testperch.com/share/testperch/ladybird-playwright/tests). The high-density viewport example includes a screenshot and trace from each browser. The [browser bug reproductions](https://github.com/TestPerch/playwright-ladybird/tree/main/examples/reproductions) track eleven browser bugs with identical assertions in both projects. Six now pass in Ladybird 2026.49.1.

This experimental adapter uses Ladybird’s WebDriver and Playwright’s WebDriver BiDi backend. The tested combination is Playwright 1.62.1, Ladybird 2026.49.1 and Node.js 24 or later.

## Try the examples

```sh
git clone https://github.com/TestPerch/playwright-ladybird.git
cd playwright-ladybird
npm ci
npm run install:browser
npx playwright install chromium
npm test
```

The full suite includes known Ladybird failures, so `npm test` currently exits with a failure. Run `npm test -- --grep-invert @browser-bug` for the passing adapter examples.

The examples run on local HTML. On a fresh Ubuntu 24.04 runner, install Chromium with `npx playwright install --with-deps chromium` and install Ladybird’s system libraries with `sudo apt-get install -y libegl1 libglx0 libopengl0 libx11-xcb1 libwayland-client0`. The [GitHub Actions workflow](https://github.com/TestPerch/playwright-ladybird/blob/main/.github/workflows/examples.yml) shows the full setup.

## Use it in an existing project

Install the adapter from npm alongside the supported version of Playwright Test.

```sh
npm install --save-dev @playwright/test@1.62.1 @testperch/playwright-ladybird
npx playwright-ladybird install
```

Add the preset to your Playwright configuration. Your specs can keep importing `test` and `expect` from `@playwright/test`.

```ts
import { defineConfig } from "@playwright/test";
import { ladybird } from "@testperch/playwright-ladybird";

export default defineConfig({
  use: { viewport: { width: 1280, height: 720 } },
  projects: [
    { name: "Chromium", use: { browserName: "chromium" } },
    { name: "Ladybird", use: ladybird },
  ],
});
```

Run `npx playwright test --project=Ladybird`. The installer uses curl, verifies the official AppImage’s SHA-256 checksum and extracts it under `$XDG_CACHE_HOME/playwright-ladybird` or `~/.cache/playwright-ladybird`. To use an existing installation, set `LADYBIRD_WEBDRIVER` to the absolute path of its `ladybird-driver` executable.

Use `use.viewport` for a shared desktop layout or `page.setViewportSize()` to exercise responsive breakpoints in one test. Pages and popups exposed to Playwright use the context's viewport and device pixel ratio. Set `viewport: null` to use Ladybird's native window size.

## Limitations

These apply to Playwright 1.62.1 and the official Ladybird 2026.49.1 release.

- **Platform.** The installer and headless launcher support Linux x64. The adapter is pinned to Playwright 1.62.1 because it uses that version’s WebDriver BiDi backend.
- **Browser identity.** Playwright’s `browserName` fixture reports `firefox` while running Ladybird. Use the project name to distinguish browsers in reports and test fixtures.
- **Downloads and proxies.** Keep the preset’s `acceptDownloads: false`. The adapter does not support per-context proxies.
- **Screen emulation.** The layout viewport resizes and CSS width and orientation media queries follow it. Headless Ladybird's physical screen is fixed at 1920 × 1080 device pixels. The Screen API reports that native screen in CSS pixels. An explicit screen size must match the layout viewport or the native screen. Mobile screen orientation is unsupported. A script that reads a popup’s dimensions synchronously inside the opening task can see the initial window size.
- **Frames.** Keyboard actions follow focus into nested cross-site frames. Playwright’s BiDi backend can time out clicking an element inside a CSS-transformed iframe.
- **Date fields.** After a date input regains focus, typing a replacement date may change only the year.
- **Intercepted reloads.** Reloading a document served by `route.fulfill()` can cancel navigation and leave the previous document visible.
- **Screenshots.** A full-page screenshot can show black pixels below the visible viewport. Viewport screenshots work for capturing visible content.
- **Network assertions.** A fetch from a dedicated worker can finish without a Playwright response event. A cross-site iframe can also keep `waitForLoadState("networkidle")` pending after it loads. Use a visible UI assertion when that is the state the test needs.

## License

The adapter is MIT licensed. The installer downloads Ladybird directly from its project. [Adapter license](LICENSE) · [Ladybird](https://github.com/LadybirdBrowser/ladybird)
