// The project history (src/gitHistory.ts) against the host's own git, in a temp folder.
//   node --test scripts/git-history.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { changesIn, changesSince, commitAll, diffSince, ensureRepo, filesAt, log, restore, sidesOf, turnMessage, withIgnores } from "../src/gitHistory.ts";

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
