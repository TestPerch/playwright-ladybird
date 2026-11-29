import { homedir } from "node:os";
import { join } from "node:path";

export const release = "2026.48.0";
export const browserDirectory = join(
  process.env.XDG_CACHE_HOME || join(homedir(), ".cache"),
  "playwright-ladybird", release,
);
export const browserDriver = join(browserDirectory, "usr", "bin", "WebDriver");
