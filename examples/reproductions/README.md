# Browser bug reproductions

Each fixture has a Playwright test that asserts the same behavior in Chromium and Ladybird. All eleven bugs reproduced on Ladybird 2026.48.0. With the 0.0.4 adapter, Playwright 1.62.1 and Ladybird 2026.49.1 on Linux x64, **six now pass and five still reproduce**.

| Fixture | What to check | Observed on 2026.48.0 | 2026.49.1 |
| --- | --- | --- | --- |
| [Boxless button](pages/boxless-button.html) | Click the text of the `display: contents` button. A trusted click should target the button. | The body receives the click. | [Fixed](https://github.com/LadybirdBrowser/ladybird/pull/16633) |
| [Dialog after DOM updates](pages/dialog-after-dom-updates.html) | Open the page. Both calls to `showModal()` should produce block display. | The second dialog has display `none`. | [Fixed](https://github.com/LadybirdBrowser/ladybird/pull/16637) |
| [Modal backdrop](pages/modal-backdrop.html) | Read the pair of point queries before, during and after the modal. Both should identify the dialog while it is open. | Both return the underlying button. | [Fixed](https://github.com/LadybirdBrowser/ladybird/pull/16638) |
| [Editable table](pages/control-end-in-table.html) | Press Control+End from the first cell. The caret should move to the end of “After”. | The caret stays in “One”. | [Fixed](https://github.com/LadybirdBrowser/ladybird/pull/16634) |
| [Date field](pages/refocus-date.html) | Enter April 4, 2024, focus the other control, refocus the field, then type January 1, 2020. | Only the year changes. | Reproduces |
| [SVG preview](pages/selected-svg.html) | Choose the supplied [icon.svg](pages/icon.svg). Expect `image/svg+xml` and an 8 × 8 preview. | The file reports `text/plain` and the preview is 0 × 0. | [Fixed](https://github.com/LadybirdBrowser/ladybird/pull/16636) |
| [Full-page screenshot](pages/full-page.html) | Capture the document from the top and sample the lime square below the viewport. | The screenshot has the correct height, but the square is black. | Reproduces |
| [Nested frame input](pages/frames.html) | Open `/frames.html?depth=2&cross` on 127.0.0.1. Focus the middle input, then the innermost input. Send a Playwright key action. | The middle input receives the key. The inner input stays empty. | [Fixed](https://github.com/LadybirdBrowser/ladybird/pull/16641) |
| [Dedicated worker fetch](pages/worker-fetch.html) | Click “Fetch messages”. The window and worker both finish reading their response. Observe both HTTP responses through Playwright. | Only the window response reaches the listener. | Reproduces |
| [Frame network idle](pages/frames.html) | Open `/frames.html?depth=1&cross` on 127.0.0.1. Wait for the child input, its document request to finish, and the page to reach network idle. | The input loads, but the cross-site request stays pending. The same-site control completes. | Reproduces |
| [Fulfilled document reload](pages/reload.html) | Run the matching test. Its route handler serves generation 1 on navigation and generation 2 on reload. | WebDriver cancels the reload and the page still shows generation 1. | Reproduces |

Two other WebDriver findings already pass through the adapter. The [single-level frame example](../frames.spec.ts) checks trusted typing across sibling frames. The [viewport example](../viewport.spec.ts) checks density and sizing when opening new windows.

## Run the comparisons

From the repository root, after installing the browsers, run the paired tests or select one by its title.

```sh
npm test -- --grep @browser-bug
npm test -- --grep 'a selected SVG'
```

The tests start their own loopback server. To explore the fixtures manually, run `python3 -m http.server 8000 --bind 127.0.0.1 --directory examples/reproductions/pages` and open `http://127.0.0.1:8000/`. The frame fixtures alternate between 127.0.0.1 and localhost on the same port. The network, reload and screenshot cases use the Playwright assertions to observe the driver.

Playwright reports each observed failure normally and returns a failing exit code. The required GitHub check allows failures only for the five remaining Ladybird bugs, and only when the measured value and failing assertion match the documented bug. A fix records a pass automatically. All six fixed cases, every Chromium case, the adapter examples and all setup steps must pass. Traces and viewport screenshots are retained on failure, and the full-page case attaches the actual capture from both browsers. [Paired Playwright tests](browser-bugs.spec.ts) · [Public test histories](https://testperch.com/share/testperch/ladybird-playwright/tests)
