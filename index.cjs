// This channel selects Playwright's WebDriver BiDi implementation.
exports.ladybird = {
	browserName: "firefox",
	channel: "moz-ladybird",
	acceptDownloads: false,
	launchOptions: { executablePath: require.resolve("./launcher.mjs") },
};
