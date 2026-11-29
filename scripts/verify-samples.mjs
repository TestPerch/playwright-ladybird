import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The required check covers every discovered example, including when a remote
// reporting policy would otherwise filter out a case before execution.
function readCases(path) {
  const cases = new Map();
  function visit(suite) {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests) {
        cases.set(`${spec.id}/${test.projectId}`, { title: spec.title, ...test });
      }
    }
    for (const child of suite.suites ?? []) visit(child);
  }
  visit(JSON.parse(readFileSync(path, "utf8")));
  return cases;
}

const expected = readCases(process.argv[2]);
const actual = readCases(process.argv[3]);
assert.deepEqual(new Set([...expected.values()].map(test => test.projectName)), new Set(["Chromium", "Ladybird"]));
for (const [key, test] of expected) {
  const result = actual.get(key);
  const label = `[${test.projectName}] ${test.title}`;
  assert.ok(result, `Missing example: ${label}`);
  assert.equal(result.expectedStatus, "passed", label);
  assert.deepEqual(result.results.map(attempt => attempt.status), ["passed"], label);
}
console.log(`Verified all ${expected.size} browser examples passed.`);
