// The data disk's health check at boot, the hand-off wait between kernels and the rebuild's
// loop guard (src/diskHealth.ts), without a browser or a VM. Milliseconds, one process.
//   node --test scripts/disk-health.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { AUTO_REPAIR_WINDOW_MS, HANDOFF_GRACE_MS, diskDamage, handoffWaitMs, mayAutoRepair } from "../src/diskHealth.ts";

const probe = (dmesg, { dev = "wdb", errors = 0 } = {}) => `dev=${dev}\nerrors=${errors}\n${dmesg}`;

test("a clean mount, and a journal replay after a reload, are fine", () => {
  assert.equal(diskDamage(probe("[    0.051] EXT4-fs (wdb): mounted filesystem 5a1c… r/w with ordered data mode. Quota mode: none.")), null);
  assert.equal(diskDamage(probe("[    0.057] EXT4-fs (wdb): recovery complete\n[    0.058] EXT4-fs (wdb): mounted filesystem r/w with ordered data mode.")), null);
});

test("the reported boot: mounted, but with checksum errors and the root overlay read-only", () => {
  const why = diskDamage(probe(`[0.330] EXT4-fs error (device wdb): htree_dirblock_to_tree:1051: inode #131345: comm mount: Directory block failed checksum
[0.330] overlayfs: failed to create directory /data/distros/alpine/work/work (errno: 17); mounting read-only
[0.725] EXT4-fs warning (device wdb): ext4_dirblock_csum_verify:375: inode #131357: comm rm: No space for directory leaf checksum. Please run e2fsck -D.
[0.725] EXT4-fs error (device wdb): htree_dirblock_to_tree:1051: inode #131357: comm rm: Directory block failed checksum`));
  assert.ok(why);
  assert.match(why, /overlayfs: failed to create directory/);
  assert.match(why, /Directory block failed checksum/);
  assert.doesNotMatch(why, /^\[/m); // timestamps dropped
});

test("journal trouble and an error count from an earlier session count too", () => {
  assert.match(diskDamage(probe("[1.2] JBD2: Invalid checksum recovering data block 1234 in log")), /JBD2/);
  assert.match(diskDamage(probe("[3.1] Aborting journal on device wdb-8.")), /Aborting journal/);
  assert.match(diskDamage(probe("", { errors: 17 })), /17 ext4 errors recorded on wdb/);
});

test("another device's lines are not the data disk's", () => {
  assert.equal(diskDamage(probe("[0.2] EXT4-fs error (device wdc): ext4_lookup: deleted inode referenced", { dev: "wdb" })), null);
});

test("the hand-off waits out the previous kernel's grace, and no more", () => {
  const now = 1_000_000;
  assert.equal(handoffWaitMs(null, now), 0); // nobody had the disk
  assert.equal(handoffWaitMs(now - 60_000, now), 0); // long gone
  assert.equal(handoffWaitMs(now - 1000, now), HANDOFF_GRACE_MS - 1000); // a quick reload
  assert.equal(handoffWaitMs(now, now), HANDOFF_GRACE_MS);
  assert.equal(handoffWaitMs(now + 5000, now), HANDOFF_GRACE_MS); // clock stepped back: capped
  assert.equal(handoffWaitMs(Number.NaN, now), 0);
});

test("a disk is rebuilt by itself once per window, per store", () => {
  const now = 5_000_000;
  assert.equal(mayAutoRepair(null, "v0id-disk-a", now), true);
  assert.equal(mayAutoRepair({ store: "v0id-disk-a", at: now - 1000 }, "v0id-disk-a", now), false);
  assert.equal(mayAutoRepair({ store: "v0id-disk-a", at: now - AUTO_REPAIR_WINDOW_MS }, "v0id-disk-a", now), true);
  assert.equal(mayAutoRepair({ store: "v0id-disk-a", at: now - 1000 }, "v0id-disk-b", now), true);
});
