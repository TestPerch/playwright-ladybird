import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Discovery is independent of the reporter and its remote execution plan.
function readCases(path) {
  const report = JSON.parse(readFileSync(path, "utf8"));
  assert.deepEqual(report.errors, [], "Playwright reported a suite error");
  const cases = new Map();
  function visit(suite) {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests) {
        const key = `${spec.id}/${test.projectId}`;
        assert.ok(!cases.has(key), `Duplicate example: ${key}`);
        cases.set(key, { spec, test });
      }
    }
    for (const child of suite.suites ?? []) visit(child);
  }
  visit(report);
  return cases;
}

const [discoveryPath, resultsPath, exitCode] = process.argv.slice(2);
const expected = readCases(discoveryPath);
const actual = readCases(resultsPath);
const chromium = new Set();
const ladybird = new Set();
let knownFailures = 0;
assert.deepEqual(new Set(actual.keys()), new Set(expected.keys()), "Executed examples differ from discovery");
for (const [key, { spec, test }] of expected) {
  const result = actual.get(key).test;
  const label = `[${test.projectName}] ${spec.title}`;
  assert.ok(["Chromium", "Ladybird"].includes(test.projectName), label);
  const projectCases = test.projectName === "Ladybird" ? ladybird : chromium;
  projectCases.add(JSON.stringify([spec.file, spec.line, spec.column, spec.title]));
  assert.equal(result.expectedStatus, "passed", label);
  assert.equal(result.results.length, 1, `Missing attempt or unexpected retry: ${label}`);
  const [attempt] = result.results;
  if (attempt.status === "passed") continue;

  assert.ok(test.projectName === "Ladybird" && spec.file.startsWith("reproductions/") &&
    spec.tags.includes("browser-bug"), `Regression: ${label}`);
  assert.equal(attempt.status, "failed", label);
  assert.equal(attempt.errors.length, 1, label);
  const observations = attempt.annotations.filter(annotation => annotation.type === "observed-browser-bug");
  assert.equal(observations.length, 1, `Failure did not match the confirmed observation: ${label}`);
  assert.equal(attempt.errors[0].message.split("\n")[0], `Error: ${observations[0].description}`, label);
  knownFailures++;
}
assert.ok(chromium.size > 0, "No Chromium examples discovered");
assert.deepEqual(chromium, ladybird, "Every example needs both browser projects");
assert.equal(exitCode, knownFailures ? "1" : "0", "Unexpected Playwright exit code");
console.log(`Verified ${actual.size - knownFailures} passes and ${knownFailures} confirmed Ladybird failures.`);
