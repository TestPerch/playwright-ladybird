import { homedir } from "node:os";
import { join } from "node:path";

export const release = "2026.49.1";
export const checksum = "3082f7d3106229ee331ec73eadb8b21d0f36e2bbb94ea0be75d310bb94a943e4";
export const driverPath = join("usr", "bin", "ladybird-driver");
export const browserDirectory = join(
  process.env.XDG_CACHE_HOME || join(homedir(), ".cache"),
  "playwright-ladybird", release,
);
export const browserDriver = join(browserDirectory, driverPath);
