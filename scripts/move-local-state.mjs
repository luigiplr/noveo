#!/usr/bin/env node
// After pulling the move to apps/ and packages/ (2026-12-14): what git doesn't track stays where
// it was, so this moves it where the new layout looks for it. The Linux disk images and splits,
// local env files, the browser profiles the scripts keep, the Relay's Rust build, the restored
// guides. Safe to run twice: it skips what is already in place and never overwrites.
//   node scripts/move-local-state.mjs
import { existsSync, mkdirSync, readdirSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("..", import.meta.url));
/** @param {string} p */
const web = (p) => `apps/web/${p}`;
/** @type {[string, string][]} */
const moves = [
  ["public/unk", web("public/unk")],
  ["public/wp/noveo-connect.zip", web("public/wp/noveo-connect.zip")],
  ["dist-disk", web("dist-disk")],
  ["desktop/src-tauri/target", "apps/relay/src-tauri/target"],
  ["guest/.agents", "packages/guest/.agents"],
  ["guest/net/node_modules", "packages/guest/net/node_modules"],
];
// The dotfiles the web app's tools read from their own folder: env files, Wrangler's vars, profiles.
for (const name of readdirSync(repo)) {
  if (/^\.env|^\.dev\.vars|^\.(smoke|ui|e2e|mcp|lab|deploy)-profile|^\.ui-profile-|^\.ui-shots$|^\.e2e-results$/.test(name)) moves.push([name, web(name)]);
}
let moved = 0;
for (const [from, to] of moves) {
  const src = join(repo, from), dst = join(repo, to);
  if (!existsSync(src)) continue;
  if (existsSync(dst)) { console.log(`skip ${from}: ${to} is already there`); continue; }
  mkdirSync(dirname(dst), { recursive: true });
  renameSync(src, dst);
  console.log(`moved ${from} → ${to}`);
  moved++;
}
console.log(moved ? `${moved} moved. Run pnpm install once, then pnpm dev.` : "nothing to move");
