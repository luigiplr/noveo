// Fallback for packs too large to decode in the page: three parts download at once but enter
// zstd in order; 20 MiB parts (scripts/pack-harness.mjs) bound the prefetch buffer to 60 MiB.
export const UNPACK = `import { writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { constants, createZstdDecompress } from "node:zlib";
const [base, parts, sum, windowLog, progress] = process.argv.slice(2);
const tar = spawn("tar", ["xf", "-"], { stdio: ["pipe", "inherit", "inherit"] });
const done = new Promise((ok, no) => tar.on("close", (code) => (code === 0 ? ok() : no(new Error("tar exited " + code)))));
const unz = createZstdDecompress({ params: { [constants.ZSTD_d_windowLogMax]: Number(windowLog) } });
unz.on("error", (e) => { console.error("couldn't unpack: " + e.message); process.exit(4); });
unz.pipe(tar.stdin);
const hash = createHash("sha512");
let n = 0, last = 0;
const consume = async (chunk) => {
  hash.update(chunk); n += chunk.length;
  if (!unz.write(chunk)) await new Promise((r) => unz.once("drain", r));
  if (Date.now() - last > 500) { last = Date.now(); writeFileSync(progress, String(n)); }
};
const count = Number(parts), ahead = 3, pending = new Map();
const get = (i) => {
  const p = (async () => {
    const res = await fetch(base + i);
    if (!res.ok || !res.body) { console.error("download failed: HTTP " + res.status); process.exit(2); }
    return new Uint8Array(await res.arrayBuffer());
  })();
  p.catch(() => {}); // A later part may fail before its ordered turn; its await still reports it.
  pending.set(i, p);
};
for (let i = 0; i < Math.min(ahead, count); i++) get(i);
for (let i = 0; i < count; i++) {
  const bytes = await pending.get(i);
  pending.delete(i);
  if (i + ahead < count) get(i + ahead);
  for (let at = 0; at < bytes.length; at += 2 ** 20) await consume(bytes.subarray(at, at + 2 ** 20));
}
unz.end();
await done;
writeFileSync(progress, String(n));
if (hash.digest("hex") !== sum) { console.error("the download didn't match its checksum"); process.exit(3); }
`;
