#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { access, chmod, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { browserDirectory, browserDriver, release } from "../browser.mjs";

const checksum = "2c9028b48724bb1dc3858bdaf58a273c83db5e6d96be0b0b5966cb2a1ec8c0fc";

async function installed() {
  try {
    await access(browserDriver, constants.X_OK);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

async function install() {
  if (process.platform !== "linux" || process.arch !== "x64") {
    throw new Error("The pinned Ladybird release requires Linux x64.");
  }
  if (await installed()) return;
  await mkdir(dirname(browserDirectory), { recursive: true });
  const staging = await mkdtemp(join(dirname(browserDirectory), ".install-"));
  try {
    const file = join(staging, "Ladybird.AppImage");
    const url = `https://download.ladybird.org/linux/${release}/ladybird-${release}-Linux-x86_64.AppImage`;
    execFileSync("curl", ["--fail", "--location", "--retry", "2", "--silent", "--show-error", "--output", file, url], { stdio: "inherit" });
    const digest = createHash("sha256");
    for await (const chunk of createReadStream(file)) digest.update(chunk);
    if (digest.digest("hex") !== checksum) throw new Error("Ladybird download failed checksum verification.");
    await chmod(file, 0o700);
    execFileSync(file, ["--appimage-extract"], { cwd: staging, stdio: ["ignore", "ignore", "inherit"] });
    await access(join(staging, "squashfs-root", "usr", "bin", "WebDriver"), constants.X_OK);
    try {
      await rename(join(staging, "squashfs-root"), browserDirectory);
    } catch (error) {
      // A concurrent installer can finish between our initial check and rename.
      if (!["EEXIST", "ENOTEMPTY"].includes(error.code) || !(await installed())) throw error;
    }
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

if (process.argv.length === 3 && process.argv[2] === "install") {
  try {
    await install();
    console.log(browserDriver);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
} else {
  console.error("Usage: playwright-ladybird install");
  process.exitCode = process.argv[2] === "--help" ? 0 : 1;
}
