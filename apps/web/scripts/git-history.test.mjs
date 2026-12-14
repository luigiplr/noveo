// The project history (src/gitHistory.ts) against the host's own git, in a temp folder.
//   node --test scripts/git-history.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import {
  changesIn, changesSince, commitAll, compareDirections, diffSince, directions, ensureRepo, filesAt, keepDirection, log, removeDirection,
  renameDirection, restore, sidesBetween, sidesOf, startDirection, switchDirection, turnMessage, withIgnores,
} from "../src/gitHistory.ts";

function host(dir) {
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  return {
    git: (args, input) => new Promise((res) => {
      const p = execFile("git", args, { cwd: dir, env, encoding: "buffer" }, (err, stdout, stderr) => res({ code: err ? (err.code ?? 1) : 0, stdout: new Uint8Array(stdout), stderr: stderr.toString() }));
      if (input !== undefined) p.stdin.end(input); else p.stdin.end();
    }),
    read: async (p) => (existsSync(join(dir, p)) ? readFileSync(join(dir, p), "utf8") : null),
    write: async (p, t) => { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), t); },
  };
}

test(".gitignore gets what it lacks, and is left alone when it has it", () => {
  assert.match(withIgnores(null), /node_modules\/\n\.next\/\n\.env\*\.local/);
  assert.equal(withIgnores("node_modules\n.next\n.env*.local\n"), null);
  assert.equal(withIgnores("/node_modules"), "/node_modules\n.next/\n.env*.local\n");
});

test("turn messages use the summary, then the request", () => {
  assert.equal(turnMessage("make a todo app", "Built a **todo** app with filters. I tried adding three."), "Built a todo app with filters.\n\nAsked: make a todo app");
  assert.match(turnMessage("fix the header", ""), /^fix the header\n/);
});

test("init, commit per turn, diff, restore, and read a commit's files", async () => {
  const dir = mkdtempSync(join(tmpdir(), "noveo-git-"));
  try {
    const h = host(dir);
    await h.write("app/page.jsx", "one\n");
    await h.write(".env.local", "SECRET=1\n");
    assert.equal(await ensureRepo(h), true);
    assert.equal(await ensureRepo(h), true); // a second open changes nothing
    const [start] = await log(h);
    assert.equal(start.subject, "Start");
    assert.ok(!(await filesAt(h, "HEAD")).has(".env.local"), "the secrets file is never committed");

    await h.write("app/page.jsx", "two\n");
    await h.write("app/new.jsx", "new\n");
    assert.match(await diffSince(h, { turns: 1 }), /app\/new\.jsx[\s\S]*\+two/);
    const c = await commitAll(h, turnMessage("change it", "Changed the page."));
    assert.equal(c.subject, "Changed the page.");
    assert.equal(await commitAll(h, "nothing"), null);
    assert.match(await diffSince(h, { turns: 2 }), /\+two/);
    assert.match(await diffSince(h, { turns: 1 }), /No changes/);

    const r = await restore(h, start.short);
    assert.deepEqual(r.changed.sort(), ["app/new.jsx", "app/page.jsx"]);
    assert.equal(readFileSync(join(dir, "app/page.jsx"), "utf8"), "one\n");
    assert.equal(existsSync(join(dir, "app/new.jsx")), false);
    assert.equal(existsSync(join(dir, ".env.local")), true, "ignored files stay");
    assert.match(r.commit.subject, /^Restore [0-9a-f]{7}: Start$/);
    assert.equal((await log(h)).length, 3);

    assert.deepEqual((await changesSince(h, c.sha)).map((f) => [f.path, f.status]).sort(), [["app/new.jsx", "removed"], ["app/page.jsx", "changed"]]);
    const back = await restore(h, c.sha, "Restored change it");
    assert.equal(back.commit.subject, "Restored change it");
    assert.equal(readFileSync(join(dir, "app/page.jsx"), "utf8"), "two\n");

    const files = await filesAt(h, c.sha);
    assert.equal(files.get("app/page.jsx"), "two\n");
    assert.equal(files.get("app/new.jsx"), "new\n");
    await assert.rejects(restore(h, "nope"), /not a commit/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a version's changed files, both sides of one, and work not saved yet", async () => {
  const dir = mkdtempSync(join(tmpdir(), "noveo-git-"));
  try {
    const h = host(dir);
    await h.write("app/page.jsx", "one\n");
    await h.write("old.txt", "bye\n");
    await ensureRepo(h);
    const [first] = await log(h, 1);
    // The first version: everything is new.
    assert.ok((await changesIn(h, first.sha)).every((c) => c.status === "added"));
    assert.deepEqual(await sidesOf(h, first.sha, "app/page.jsx"), { before: null, after: "one\n" });

    await h.write("app/page.jsx", "one\ntwo\n");
    await h.write("new.txt", "hi\n");
    rmSync(join(dir, "old.txt"));
    const pending = await changesIn(h, null);
    assert.deepEqual(pending.map((c) => [c.path, c.status, c.added, c.removed]).sort(), [
      ["app/page.jsx", "changed", 1, 0], ["new.txt", "added", 1, 0], ["old.txt", "removed", 0, 1],
    ]);
    assert.deepEqual(await sidesOf(h, null, "new.txt"), { before: null, after: "hi\n" });

    const c = await commitAll(h, "Second");
    assert.equal((await changesIn(h, c.sha)).length, 3);
    assert.deepEqual(await sidesOf(h, c.sha, "app/page.jsx"), { before: "one\n", after: "one\ntwo\n" });
    assert.deepEqual(await sidesOf(h, c.sha, "old.txt"), { before: "bye\n", after: null });
    assert.deepEqual(await changesIn(h, null), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const text = (dir, p) => (existsSync(join(dir, p)) ? readFileSync(join(dir, p), "utf8") : null);
const git = async (h, ...args) => new TextDecoder().decode((await h.git(args)).stdout).trim();

test("directions: start from any version, switch with nothing lost, rename, compare, remove", async () => {
  const dir = mkdtempSync(join(tmpdir(), "noveo-git-"));
  try {
    const h = host(dir);
    await h.write("app/page.jsx", "one\n");
    await ensureRepo(h);
    const [start] = await log(h, 1);
    await h.write("app/page.jsx", "two\n");
    const second = await commitAll(h, "Second");

    let list = await directions(h);
    assert.deepEqual(list.map((d) => [d.name, d.label, d.current, d.main]), [["main", "Main", true, true]]);

    // From the first version, with work not saved yet: it is committed to main first.
    await h.write("app/page.jsx", "two, edited\n");
    const a = await startDirection(h, start.sha);
    assert.equal(a.direction.label, "Direction 2");
    assert.equal(a.direction.current, true);
    assert.deepEqual(a.changed, ["app/page.jsx"]);
    assert.equal(text(dir, "app/page.jsx"), "one\n");
    assert.equal(await git(h, "log", "-1", "--format=%s", "main"), "Before trying Direction 2");

    // A turn on it commits to it, not to main; a new file appears only here.
    await h.write("app/page.jsx", "dark\n");
    await h.write("app/dark.css", "body{}\n");
    await commitAll(h, "Dark theme");
    assert.equal(await git(h, "log", "-1", "--format=%s", "direction-2"), "Dark theme");
    assert.equal(await git(h, "log", "-1", "--format=%s", "main"), "Before trying Direction 2");
    await assert.rejects(startDirection(h, second.sha, "direction 2"), /already a direction/);

    const r = await renameDirection(h, "Direction 2", "Dark");
    assert.equal(r.label, "Dark");
    await assert.rejects(renameDirection(h, "main", "Other"), /keeps its name/);
    list = await directions(h);
    assert.deepEqual(list.map((d) => [d.label, d.current]), [["Main", false], ["Dark", true]]);
    assert.equal(list[1].tip.subject, "Dark theme");

    // Compare the two newest versions.
    const diff = await compareDirections(h, "main", "Dark");
    assert.deepEqual(diff.map((c) => [c.path, c.status]).sort(), [["app/dark.css", "added"], ["app/page.jsx", "changed"]]);
    assert.deepEqual(await sidesBetween(h, "main", "dark", "app/page.jsx"), { before: "two, edited\n", after: "dark\n" });

    // Back to main: its files, the direction's new file gone, ignored files untouched.
    await h.write(".env.local", "SECRET=1\n");
    const back = await switchDirection(h, "Main");
    assert.deepEqual(back.changed.sort(), ["app/dark.css", "app/page.jsx"]);
    assert.equal(text(dir, "app/page.jsx"), "two, edited\n");
    assert.equal(text(dir, "app/dark.css"), null);
    assert.equal(text(dir, ".env.local"), "SECRET=1\n");
    assert.deepEqual((await switchDirection(h, "main")).changed, []);
    await assert.rejects(switchDirection(h, "nope"), /No direction called/);

    // Remove: never the current one or main; the versions stay reachable.
    await assert.rejects(removeDirection(h, "Main"), /Switch to another/);
    const tip = list[1].tip.sha;
    await removeDirection(h, "Dark");
    assert.deepEqual((await directions(h)).map((d) => d.label), ["Main"]);
    assert.match(await git(h, "for-each-ref", "--format=%(objectname)", "refs/noveo/"), new RegExp(tip));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("keep this one: main takes the direction's files, moving only forward", async () => {
  const dir = mkdtempSync(join(tmpdir(), "noveo-git-"));
  try {
    const h = host(dir);
    await h.write("app/page.jsx", "one\n");
    await ensureRepo(h);
    const [start] = await log(h, 1);

    // Main hasn't moved since: a fast-forward, no new version.
    await startDirection(h, start.sha, "Blue");
    await h.write("app/page.jsx", "blue\n");
    const blue = await commitAll(h, "Blue");
    const ff = await keepDirection(h, "Blue");
    assert.equal(ff.commit, null);
    assert.deepEqual(ff.changed, []);
    assert.equal(await git(h, "rev-parse", "main"), blue.sha);
    assert.deepEqual((await directions(h)).map((d) => [d.label, d.current]), [["Main", true]]);

    // Main moved on, and a direction from an older version: a merge with the direction's files.
    await h.write("app/page.jsx", "main moved\n");
    await h.write("app/main-only.jsx", "x\n");
    const moved = await commitAll(h, "Main moved");
    await startDirection(h, start.sha, "Green");
    await h.write("app/page.jsx", "green\n");
    const green = await commitAll(h, "Green");
    await switchDirection(h, "Main");
    await assert.rejects(keepDirection(h, "Main"), /already the main line/);
    const k = await keepDirection(h, "Green");
    assert.equal(k.commit.subject, "Kept Green");
    assert.deepEqual(k.changed.sort(), ["app/main-only.jsx", "app/page.jsx"]);
    assert.equal(text(dir, "app/page.jsx"), "green\n");
    assert.equal(text(dir, "app/main-only.jsx"), null);
    assert.equal(await git(h, "rev-parse", "HEAD^1"), moved.sha, "main's own versions stay in its history");
    assert.equal(await git(h, "rev-parse", "HEAD^2"), green.sha, "and so do the direction's");
    assert.equal(await git(h, "symbolic-ref", "--short", "HEAD"), "main");
    assert.deepEqual((await directions(h)).map((d) => d.label), ["Main"]);
    assert.deepEqual(await changesIn(h, null), [], "nothing left uncommitted");
    assert.equal((await log(h, 1))[0].subject, "Kept Green");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
