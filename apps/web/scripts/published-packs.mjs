// A packed CLI that's already on the asset host is downloaded, not packed again. Packing isn't
// byte-for-byte repeatable, and a pack's keys there are immutable (scripts/upload-assets.mjs stops a
// deploy whose copy differs), so a fresh checkout must ship the copy pages already read.
// scripts/stage-assets.mjs calls this before scripts/pack-harness.mjs, for the versions it lacks.
import { createHash } from "node:crypto";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Whether the parts, end to end, are the pack `index` describes. */
export function packMatches(index, parts) {
  if (!Number.isInteger(index?.parts) || parts.length !== index.parts) return false;
  const hash = createHash("sha512");
  let size = 0;
  for (const p of parts) { hash.update(p); size += p.length; }
  return size === index.size && hash.digest("hex") === index.sha512;
}

/**
 * Downloads pack `name` (`<id>-<version>`) from `origin` into `<dir>/<name>/`, checked against its
 * index's SHA-512. Resolves true when it's there now; false when the host doesn't have it (404),
 * so the caller packs it. Anything else (a part that doesn't match, a 5xx) throws.
 */
export async function fetchPublishedPack(origin, name, dir, fetchImpl = fetch) {
  const base = `${origin}/harness/${name}/`;
  const ixRes = await fetchImpl(`${base}index.json`, { cache: "no-store" });
  if (ixRes.status === 404) return false;
  if (!ixRes.ok) throw new Error(`${base}index.json: HTTP ${ixRes.status}`);
  const indexText = await ixRes.text();
  const index = JSON.parse(indexText);
  const parts = [];
  for (let i = 0; i < index.parts; i++) {
    const r = await fetchImpl(`${base}${i}`, { cache: "no-store" });
    if (!r.ok) throw new Error(`${base}${i}: HTTP ${r.status}`);
    parts.push(new Uint8Array(await r.arrayBuffer()));
  }
  if (!packMatches(index, parts)) throw new Error(`${base}: the parts don't match their index's checksum`);
  // Written beside, then moved in, so a cut-short download never looks like a pack.
  const tmp = join(dir, `.${name}.part`);
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  parts.forEach((p, i) => writeFileSync(join(tmp, String(i)), p));
  writeFileSync(join(tmp, "index.json"), indexText);
  rmSync(join(dir, name), { recursive: true, force: true });
  renameSync(tmp, join(dir, name));
  return true;
}
