#!/usr/bin/env node
// Runs scripts/auth-schema.ts: esbuild bundles it (the Worker's TypeScript, extensionless
// imports) into a temporary file beside it, with the packages left to node_modules.
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const bundle = join(root, "scripts", `.auth-schema-${process.pid}.mjs`);
try {
  execFileSync(join(root, "node_modules/.bin/esbuild"), ["scripts/auth-schema.ts", "--bundle", "--platform=node", "--format=esm", "--packages=external", `--outfile=${bundle}`, "--log-level=warning"], { cwd: root, stdio: "inherit" });
  execFileSync(process.execPath, [bundle, ...process.argv.slice(2)], { cwd: root, stdio: "inherit" });
} finally {
  rmSync(bundle, { force: true });
}
