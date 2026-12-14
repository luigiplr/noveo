// Zips the Noveo Connect WordPress plugin (apps/wp-plugin/noveo-connect) into
// public/wp/noveo-connect.zip, with everything under noveo-connect/ as WordPress expects
// from an uploaded plugin.
//   node scripts/build-wp-plugin.mjs
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync } from "fflate";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "..", "wp-plugin", "noveo-connect");
const out = join(root, "public", "wp", "noveo-connect.zip");

/** Every file under `dir`, skipping dotfiles (.DS_Store and the like). */
function* walk(dir) {
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith(".")) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* walk(path);
    else yield path;
  }
}

// A fixed date keeps the zip byte-identical between builds of the same files.
const mtime = new Date("2026-01-01T00:00:00Z");
const files = {};
for (const path of walk(src)) {
  files[`noveo-connect/${relative(src, path).split(sep).join("/")}`] = [readFileSync(path), { mtime }];
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, zipSync(files, { level: 9 }));
console.log(`${relative(root, out)}: ${Object.keys(files).length} files`);
