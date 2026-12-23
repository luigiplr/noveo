// What a disk says it holds, and one save at a time (src/projectSaves.ts). Both once lost work:
// the save was always read as 0, so each boot put older files over the disk's, and a finished
// save still counted as running, so only the first one ever happened by itself.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { HOLDS, markLooked, oneAtATime, parseHolds, readSaved, SWAP_FILES } from "../src/projectSaves.ts";

test("a disk's project and save are read back as they were written", () => {
  const home = mkdtempSync(join(tmpdir(), "holds-"));
  const holds = () => parseHolds(execFileSync("sh", ["-c", HOLDS], { env: { ...process.env, HOME: home }, encoding: "utf8" }));
  try {
    assert.deepEqual(holds(), { id: null, rev: 0 });
    mkdirSync(join(home, ".factory"));
    writeFileSync(join(home, ".factory/rev"), "1797973434221\n");
    assert.deepEqual(holds(), { id: null, rev: 1797973434221 });
    writeFileSync(join(home, ".factory/current"), "p1\n"); // as `echo p1 >` leaves it
    assert.deepEqual(holds(), { id: "p1", rev: 1797973434221 });
  } finally {
    rmSync(home, { recursive: true });
  }
});

test("a save that finished, or failed, leaves the way clear for the next", async () => {
  let runs = 0;
  const saves = oneAtATime(async () => { if (++runs === 2) throw new Error("disk full"); });
  assert.equal(saves.busy, false);
  const first = saves.run();
  assert.equal(saves.busy, true);
  await first;
  assert.equal(saves.busy, false);
  await assert.rejects(saves.run(), /disk full/);
  assert.equal(saves.busy, false);
  await saves.run();
  assert.equal(runs, 3);
});

test("a save asked for during another runs after it", async () => {
  const gates = [];
  let running = 0, most = 0;
  const saves = oneAtATime(async () => { most = Math.max(most, ++running); await new Promise((r) => gates.push(r)); running--; });
  const a = saves.run(), b = saves.run();
  await new Promise((r) => setTimeout(r));
  assert.equal(gates.length, 1);
  gates[0]();
  await a;
  assert.equal(saves.busy, true);
  await new Promise((r) => setTimeout(r));
  gates[1]();
  await b;
  await saves.settled();
  assert.deepEqual([most, saves.busy], [1, false]);
});

test("swapping projects leaves exactly the new one's files, in the folders that were there", () => {
  const dir = mkdtempSync(join(tmpdir(), "swap-"));
  const put = (root, files) => { for (const [f, text] of Object.entries(files)) { mkdirSync(dirname(join(root, f)), { recursive: true }); writeFileSync(join(root, f), text); } };
  const app = join(dir, "app"), next = join(dir, "next"), tar = join(dir, "incoming.tar");
  try {
    put(app, { "app/page.jsx": "old", "app/gone/page.jsx": "old", "lib": "a file", "my notes.txt": "old", "next.config.mjs": "same", ".git/HEAD": "old", ".git/old": "x", "node_modules/a.js": "kept", ".next/b.js": "kept", "packages/x/node_modules/c.js": "old" });
    put(next, { "app/page.jsx": "new", "app/ünew (1)/page.jsx": "new", "lib/a.js": "now a folder", "next.config.mjs": "same", ".git/HEAD": "new" });
    execFileSync("tar", ["cf", tar, "-C", next, "."]);
    const folder = statSync(join(app, "app")).ino, config = statSync(join(app, "next.config.mjs")).ino;
    execFileSync("sh", ["-c", `set -- "${tar}"; cd "${app}" && ${SWAP_FILES}`]);
    const read = (f) => readFileSync(join(app, f), "utf8");
    assert.deepEqual([statSync(join(app, "app")).ino, statSync(join(app, "next.config.mjs")).ino], [folder, config]);
    assert.deepEqual([read("app/page.jsx"), read("app/ünew (1)/page.jsx"), read("lib/a.js"), read(".git/HEAD")], ["new", "new", "now a folder", "new"]);
    for (const f of ["app/gone", "my notes.txt", ".git/old", "packages"]) assert.equal(existsSync(join(app, f)), false, f);
    assert.deepEqual([read("node_modules/a.js"), read(".next/b.js"), existsSync(tar)], ["kept", "kept", false]);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("a saved project that can't be read is never taken for a new one", async () => {
  const fail = (name) => async () => { throw Object.assign(new Error(name), { name }); };
  const now = async () => {};
  // Never saved, and no file: new.
  assert.equal(await readSaved(fail("NotFoundError"), 0, now), null);
  // Saved once: missing or unreadable is an error, or the starter's files would be saved over it.
  await assert.rejects(readSaved(fail("NotFoundError"), 5, now), /couldn't be read/);
  await assert.rejects(readSaved(fail("NotReadableError"), 5, now), /couldn't be read/);
  await assert.rejects(readSaved(fail("NotReadableError"), 0, now), /couldn't be read/);
  // Being replaced as it's read: the next try has it.
  let tries = 0;
  assert.deepEqual(await readSaved(async () => { if (tries++ < 2) await fail("NotReadableError")(); return new Uint8Array([1]); }, 5, now), new Uint8Array([1]));
});

test("a look's mark is a whole second old, for a find that compares seconds", (t) => {
  // BusyBox's touch and GNU's take -d @seconds; macOS's doesn't.
  if (process.platform === "darwin") return t.skip("needs a touch that takes -d @seconds");
  const file = join(mkdtempSync(join(tmpdir(), "mark-")), "mark");
  const now = Math.floor(Date.now() / 1000);
  execFileSync("sh", ["-c", markLooked(file)]);
  assert.ok(Math.floor(statSync(file).mtimeMs / 1000) < now + 0.5 && Math.floor(statSync(file).mtimeMs / 1000) >= now - 1);
  rmSync(dirname(file), { recursive: true });
});
