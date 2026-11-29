# Playwright on Ladybird

Run the same Playwright spec in Chromium and the official Ladybird browser. This experimental Linux x64 adapter from TestPerch uses Ladybird’s WebDriver and Playwright’s WebDriver BiDi backend. The tested combination is Playwright 1.62.1, Ladybird 2026.48.0 and Node.js 24 or later.

## Try the examples

```sh
git clone https://github.com/TestPerch/playwright-ladybird.git
cd playwright-ladybird
npm ci
npm run install:browser
npx playwright install chromium
npm test
```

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
  projects: [
    { name: "Chromium", use: { browserName: "chromium" } },
    { name: "Ladybird", use: ladybird },
  ],
});
```

Run `npx playwright test --project=Ladybird`. The installer uses curl, verifies the official AppImage’s SHA-256 checksum and extracts it under `$XDG_CACHE_HOME/playwright-ladybird` or `~/.cache/playwright-ladybird`. To use an existing installation, set `LADYBIRD_WEBDRIVER` to the absolute path of its WebDriver executable.

## Limitations

These apply to Playwright 1.62.1 and the official Ladybird 2026.48.0 release.

- **Platform.** The installer and headless launcher support Linux x64. The adapter is pinned to Playwright 1.62.1 because it uses that version’s WebDriver BiDi backend.
- **Browser identity.** Playwright’s `browserName` fixture reports `firefox` while running Ladybird. Use the project name to distinguish browsers in reports and test fixtures.
- **Downloads and proxies.** Keep the preset’s `acceptDownloads: false`. The adapter does not support per-context proxies.
- **Screenshots.** A full-page screenshot can show black pixels below the visible viewport. Viewport screenshots work for capturing visible content.
- **Network assertions.** A fetch from a dedicated worker can finish without a Playwright response event. A cross-site iframe can also keep `waitForLoadState("networkidle")` pending after it loads. Use a visible UI assertion when that is the state the test needs.

## License

The adapter is MIT licensed. The installer downloads Ladybird directly from its project. [Adapter license](LICENSE) · [Ladybird](https://github.com/LadybirdBrowser/ladybird)
