import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

const [version, directory] = process.argv.slice(2);
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
assert.equal(pkg.name, "@testperch/playwright-ladybird");
assert.equal(version, pkg.version, "Requested version must match the reviewed package.json");
assert.equal(lock.version, version);
assert.equal(lock.packages[""].version, version);

const [packed] = JSON.parse(execFileSync("npm", [
  "pack", "--ignore-scripts", "--json", "--pack-destination", directory,
], { encoding: "utf8" }));
assert.equal(packed.version, version);
console.log(`Packed ${pkg.name}@${version} (${packed.integrity})`);
appendFileSync(process.env.GITHUB_OUTPUT, `archive=${join(directory, packed.filename)}\nintegrity=${packed.integrity}\n`);
