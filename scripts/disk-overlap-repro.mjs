// Reproduces the data disk's corruption in Node, light enough for a laptop (one kernel at a
// time, 2 vCPUs, ~5 s a boot): unkernel's CowDisk over the bundled data template, with an
// in-memory store that behaves as its IdbStore does (a save lands whole, or not at all).
//
//   node scripts/disk-overlap-repro.mjs single    a kernel killed mid-write, 3 times, then rebooted
//                                                  on what was committed: ext4 replays its journal,
//                                                  no errors (a reload alone does not tear the disk)
//   node scripts/disk-overlap-repro.mjs overlap   a second kernel opens the store while the first
//                                                  still writes for 1.5 s: "Directory block failed
//                                                  checksum", "overlayfs: ... mounting read-only",
//                                                  as the reported boot
//
// DISTRO=path/to/alpine.erofs (default public/unk/alpine.erofs, written by scripts/bake-disk.mjs).
// Prints src/diskHealth.ts's verdict on the last boot. Not a *.test.mjs: `pnpm test` skips it.
import { readFileSync } from "node:fs";
import { createKernel, CowDisk, SparseBase, readKwsparse, bundledBoot } from "unkernel";
import { DAMAGE_PROBE, diskDamage } from "../src/diskHealth.ts";

const mode = process.argv[2] ?? "single";
const DISTRO = process.env.DISTRO ?? new URL("../public/unk/alpine.erofs", import.meta.url).pathname;
const mod = await WebAssembly.compile(readFileSync(new URL("unkernel.wasm", import.meta.resolve("unkernel/node"))));
const tpl = await readKwsparse(bundledBoot(mod).datadisk);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** IdbStore's contract in memory: each save() is one transaction; a dead page's never lands. */
class MemStore {
  name = "mem"; blocks = new Map(); gen = 0; dead = false;
  async open() { return { keys: new Set(this.blocks.keys()), initialized: true, gen: this.gen, uid: "u" }; }
  async getBlocks(bs) { await sleep(Math.random() * 2); const m = new Map(); for (const b of bs) if (this.blocks.has(b)) m.set(b, this.blocks.get(b)); return m; }
  async save(puts, dels, meta) {
    await sleep(Math.random() * 8);
    if (this.dead) return new Promise(() => {});
    for (const [b, v] of puts) this.blocks.set(b, v.slice());
    for (const b of dels) this.blocks.delete(b);
    if (meta) this.gen = meta.gen;
  }
  copy() { const s = new MemStore(); s.blocks = new Map(this.blocks); s.gen = this.gen; return s; }
}

const boot = async (store) => createKernel({ module: mod, distro: { kind: "file", path: DISTRO }, disks: [await new CowDisk(SparseBase.fromKwsparse(tpl), { store, log: () => {} }).open()], cpus: 2, memoryMiB: 512, jit: true, log: () => {} });
// Many files with long names in a few directories (htree blocks), deletes, renames, copy-ups
// out of the read-only distro (overlayfs's work dir) and a sync now and then.
const work = (dir) => `mkdir -p ${dir}; cd ${dir}; i=0; while :; do i=$((i+1)); d=d$((i%8)); mkdir -p $d
  echo $i > $d/file-with-a-long-name-to-fill-directory-blocks-$i
  [ $((i%5)) = 0 ] && rm -f d$(((i+3)%8))/file-with-a-long-name-to-fill-directory-blocks-$((i-37))
  [ $((i%11)) = 0 ] && touch /etc/motd /etc/profile
  [ $((i%13)) = 0 ] && mv $d/file-with-a-long-name-to-fill-directory-blocks-$((i-13)) $d/renamed-$i 2>/dev/null
  [ $((i%40)) = 0 ] && sync; done`;

let store = new MemStore();
if (mode === "overlap") {
  const a = await boot(store);
  void a.exec("sh", ["-c", work("/home/a")], { user: "root" }).catch(() => {});
  await sleep(4000);
  const b = await boot(store); // the next page's kernel, while the old one still writes
  void b.exec("sh", ["-c", work("/home/b")], { user: "root" }).catch(() => {});
  await sleep(1500);
  void a.stop();
  await sleep(2000);
  void b.stop();
  await sleep(500);
} else {
  for (let t = 1; t <= 3; t++) {
    const a = await boot(store);
    void a.exec("sh", ["-c", work("/home/a")], { user: "root" }).catch(() => {});
    const ms = 1500 + Math.random() * 4000;
    await sleep(ms);
    store.dead = true; // the reload: no commit after this lands
    const kept = store.copy();
    void a.stop();
    await Promise.race([a.exited, sleep(5000)]).catch(() => {});
    console.log(`killed after ${(ms / 1000).toFixed(1)} s of writes, ${kept.blocks.size} blocks committed`);
    store = kept;
  }
}
const vm = await boot(store);
const ls = await vm.exec("sh", ["-c", "ls -laR /home >/dev/null 2>&1; echo files=$(find /home -type f | wc -l)"], { user: "root" });
const probe = (await vm.exec("sh", ["-c", DAMAGE_PROBE], { user: "root" })).stdout;
console.log(ls.stdout.trim());
console.log(probe.split("\n").filter((l) => !/mounted filesystem/.test(l)).join("\n"));
console.log(`diskDamage: ${diskDamage(probe) ?? "none"}`);
void vm.stop();
process.exit(0);
