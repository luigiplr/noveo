// Settings → Linux without a browser or a VM: the saved settings, and which snapshots a boot
// may resume. Milliseconds, one process.   node --test scripts/linux-config.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_LINUX, cpusOf, linuxConfig, machineDiffers, machineFor, maxCpus, setLinuxConfig } from "../src/linuxConfig.ts";
import { machineMismatch } from "../src/snapshot.ts";

test("starts from the defaults", () => {
  assert.deepEqual(linuxConfig(), DEFAULT_LINUX);
});

test("a fixed CPU count is capped at the host's threads", () => {
  assert.equal(cpusOf({ ...DEFAULT_LINUX, cpus: 999 }), maxCpus());
  assert.equal(cpusOf({ ...DEFAULT_LINUX, cpus: 1 }), 1);
});

test("the snapshot switch alone needs no new machine", () => {
  assert.equal(machineDiffers(DEFAULT_LINUX, { ...DEFAULT_LINUX, snapshots: false }), false);
  assert.equal(machineDiffers(DEFAULT_LINUX, { ...DEFAULT_LINUX, memoryMiB: 3072 }), true);
  assert.equal(machineDiffers(DEFAULT_LINUX, { ...DEFAULT_LINUX, jit: false }), true);
});

test("setLinuxConfig updates what the next boot reads", () => {
  setLinuxConfig({ memoryMiB: 4096, swap: "zram" });
  assert.equal(linuxConfig().memoryMiB, 4096);
  assert.equal(linuxConfig().swap, "zram");
  setLinuxConfig({ ...DEFAULT_LINUX });
});

test("a project's own settings go on top of the defaults, and bad ones are dropped", () => {
  assert.deepEqual(machineFor(DEFAULT_LINUX, undefined), DEFAULT_LINUX);
  assert.deepEqual(machineFor(DEFAULT_LINUX, { memoryMiB: 3072, linux: { cpus: 2, swap: "zram", jit: false, snapshots: false } }),
    { cpus: 2, memoryMiB: 3072, swap: "zram", jit: false, snapshots: false });
  assert.deepEqual(machineFor(DEFAULT_LINUX, { memoryMiB: 1000, linux: { cpus: 0, swap: "disk", jit: "no" } }), DEFAULT_LINUX);
});

test("a snapshot resumes only the machine it froze", () => {
  const snap = { cpus: 4, memoryMiB: 3072, swap: "off" };
  assert.equal(machineMismatch({ memoryMiB: 3072, swap: "off" }, snap), null, "CPUs on auto take any count");
  assert.equal(machineMismatch({ cpus: 4, memoryMiB: 3072, swap: "off" }, snap), null);
  assert.match(machineMismatch({ cpus: 2, memoryMiB: 3072, swap: "off" }, snap), /4 CPUs/);
  assert.match(machineMismatch({ memoryMiB: 2048, swap: "off" }, snap), /3072 MiB/);
  assert.match(machineMismatch({ memoryMiB: 3072, swap: "zram" }, snap), /swap/);
  // Sidecars from before the setting have no memory or swap: they were 3072 MiB, no swap.
  assert.equal(machineMismatch({ memoryMiB: 3072, swap: "off" }, { cpus: 4 }), null);
});
