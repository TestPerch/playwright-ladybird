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

The examples run on local HTML. On a fresh Ubuntu 24.04 runner, install Chromium with `npx playwright install --with-deps chromium` and install Ladybird’s system libraries with `sudo apt-get install -y libegl1 libglx0 libopengl0 libx11-xcb1 libwayland-client0`. The [GitHub Actions workflow](.github/workflows/examples.yml) shows the full setup.

## Use it in an existing project

Install from GitHub while the package is in preview. Commit the resulting lockfile to pin your installation.

```sh
npm install --save-dev @playwright/test@1.62.1 github:TestPerch/playwright-ladybird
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

Playwright’s `browserName` fixture reports `firefox` because the preset uses its BiDi backend. The launched browser is Ladybird. The project name distinguishes it in reports. Known limitations on this release include offscreen pixels in full-page screenshots, missing response events for dedicated workers and incomplete network-idle tracking for some cross-site frames.

## CI and TestPerch

The required **Browser examples (Chromium and Ladybird)** check runs the examples with one worker and verifies that each discovered example passed in both browsers. For TestPerch reporting, create a project and add its ingestion key as a repository Actions secret named `TESTPERCH_API_KEY`. This is the only setting needed for testperch.com. The reporter includes both projects in one run and attaches the PR number when the branch already has an open PR targeting main. A run completed before a PR opens appears in TestPerch under its branch and commit. Without a key, the same tests still run locally and in CI.

CI runs on branch pushes in this repository. A PR uses the check on its latest commit, and main requires the branch to be up to date. The workflow subscribes only to pushes. It uses GitHub-hosted runners, actions pinned to full commit SHAs, read-only GitHub permissions, and passes the project ingestion key only to the Playwright step.

Fork PRs are welcome for review. A maintainer reviews the proposed code, workflow, scripts and dependencies before putting the change on a branch in this repository for CI. Keep external fork workflow requests unapproved. GitHub requires approval for all external contributors in this repository; fork owners control Actions in their own copies. [GitHub Actions security guidance](https://docs.github.com/en/actions/reference/security/secure-use) · [GitHub fork approval settings](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository#controlling-changes-from-forks-to-workflows-in-public-repositories)

## License

The adapter is MIT licensed. The installer downloads Ladybird directly from its project. [Adapter license](LICENSE) · [Ladybird](https://github.com/LadybirdBrowser/ladybird)
