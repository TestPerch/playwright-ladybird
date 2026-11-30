import { defineConfig, type ReporterDescription } from "@playwright/test";
import { testPerchReporter } from "@testperch/playwright";
import { ladybird } from "@testperch/playwright-ladybird";

const reporters: ReporterDescription[] = [["list"]];
if (process.env.TESTPERCH_API_KEY) {
  const number = process.env.SAMPLE_PR_NUMBER;
  reporters.push(testPerchReporter({
    url: "https://testperch.com",
    skipAiOptimization: true,
    ...(process.env.TESTPERCH_RUN_ID ? { runId: process.env.TESTPERCH_RUN_ID } : {}),
    onlyRunFailedTestsForCiBuildRetries: false,
    ...(number ? {
      pullRequestNumber: Number(number),
      pullRequestHeadSha: process.env.GITHUB_SHA,
      pullRequestTargetBranch: "main",
    } : {}),
  }));
}
if (process.env.PLAYWRIGHT_JSON_OUTPUT_FILE) reporters.push(["json"]);

export default defineConfig({
  testDir: "./examples",
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: reporters,
  projects: [
    { name: "Chromium", use: { browserName: "chromium" } },
    { name: "Ladybird", use: ladybird },
  ],
});
