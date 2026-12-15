// The guest's sh + jq jobs (src/harness/guestScripts.ts), run for real against files in a temp
// HOME: what they keep, what they replace, and what they leave alone. Skipped without jq.
//   node --test scripts/guest-scripts.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLAUDE_FIRST_RUN, MISSING_DEPS, PI_GATEWAY, PI_SIGNINS } from "../src/harness/guestScripts.ts";

const hasJq = spawnSync("jq", ["--version"]).status === 0;
const opts = { skip: hasJq ? false : "jq is not installed" };

function home() {
  const dir = mkdtempSync(join(tmpdir(), "noveo-guest-"));
  return { dir, done: () => rmSync(dir, { recursive: true, force: true }) };
}
const run = (script, args, { HOME, cwd, input, env = {} }) =>
  execFileSync("sh", ["-c", script, "sh", ...args], { cwd: cwd ?? HOME, input, env: { PATH: process.env.PATH, HOME, ...env }, encoding: "utf8" });
const json = (f) => JSON.parse(readFileSync(f, "utf8"));

test("Claude's first run: answers added, the person's settings and other projects kept", opts, () => {
  const h = home();
  try {
    const f = join(h.dir, ".claude.json");
    writeFileSync(f, JSON.stringify({ theme: "light-daltonized", numStartups: 4, projects: { "/other": { x: 1 }, "/home/user/app": { allowedTools: ["Bash"] } } }));
    run(CLAUDE_FIRST_RUN, ["/home/user/app", "dark"], { HOME: h.dir });
    const c = json(f);
    assert.equal(c.hasCompletedOnboarding, true);
    assert.equal(c.bypassPermissionsModeAccepted, true);
    assert.equal(c.theme, "light-daltonized", "a theme the person chose stays");
    assert.equal(c.numStartups, 4);
    assert.deepEqual(c.projects["/other"], { x: 1 });
    assert.deepEqual(c.projects["/home/user/app"], { allowedTools: ["Bash"], hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true });
    // No file, or one that isn't an object: starts from {} with the page's theme.
    for (const before of [null, "not json", "[1]"]) {
      if (before === null) rmSync(f); else writeFileSync(f, before);
      run(CLAUDE_FIRST_RUN, ["/a b/app's", "light"], { HOME: h.dir });
      const d = json(f);
      assert.equal(d.theme, "light");
      assert.equal(d.projects["/a b/app's"].hasTrustDialogAccepted, true);
    }
    assert.ok(!existsSync(f + ".noveo"), "no temporary file left");
  } finally { h.done(); }
});

test("pi through a gateway: its URLs in, then out again, the person's entries kept", opts, () => {
  const h = home();
  try {
    const dir = join(h.dir, ".pi/agent"), f = join(dir, "models.json");
    // Nothing to do and no file: none is made.
    run(PI_GATEWAY, ["{}"], { HOME: h.dir });
    assert.ok(!existsSync(f));
    mkdirSync(dir, { recursive: true });
    writeFileSync(f, JSON.stringify({ providers: { openai: { headers: { a: "b" } }, mine: { baseUrl: "https://mine" } } }));
    run(PI_GATEWAY, [JSON.stringify({ anthropic: "https://gw", openai: "https://gw/v1" })], { HOME: h.dir });
    assert.deepEqual(json(f).providers, { openai: { headers: { a: "b" }, baseUrl: "https://gw/v1" }, mine: { baseUrl: "https://mine" }, anthropic: { baseUrl: "https://gw" } });
    // Back to the providers' own APIs: Noveo's URLs go, the person's headers stay.
    run(PI_GATEWAY, ["{}"], { HOME: h.dir });
    assert.deepEqual(json(f), { providers: { openai: { headers: { a: "b" } }, mine: { baseUrl: "https://mine" } } });
    // A URL the person set themselves is not taken out.
    writeFileSync(f, JSON.stringify({ providers: { anthropic: { baseUrl: "https://theirs" } } }));
    run(PI_GATEWAY, ["{}"], { HOME: h.dir });
    assert.deepEqual(json(f), { providers: { anthropic: { baseUrl: "https://theirs" } } });
    // Theirs and unreadable: left exactly as it was.
    writeFileSync(f, "{ broken");
    run(PI_GATEWAY, [JSON.stringify({ anthropic: "https://gw" })], { HOME: h.dir });
    assert.equal(readFileSync(f, "utf8"), "{ broken");
  } finally { h.done(); }
});

test("pi's sign-ins: Noveo's providers replaced, the person's kept, openai-codex's key set or cleared", opts, () => {
  const h = home();
  try {
    const dir = join(h.dir, ".pi/agent"), f = join(dir, "models.json");
    mkdirSync(dir, { recursive: true });
    writeFileSync(f, JSON.stringify({ x: 1, providers: { "noveo-old": { a: 1 }, mine: { b: 2 }, "openai-codex": { apiKey: "$NOVEO_SIGNIN_OPENAI", other: 3 } } }));
    run(PI_SIGNINS, [], { HOME: h.dir, input: JSON.stringify({ "noveo-claude": { apiKey: "$NOVEO_SIGNIN_ANTHROPIC" } }) });
    assert.deepEqual(json(f), { x: 1, providers: { mine: { b: 2 }, "openai-codex": { other: 3 }, "noveo-claude": { apiKey: "$NOVEO_SIGNIN_ANTHROPIC" } } });
    run(PI_SIGNINS, [], { HOME: h.dir, input: JSON.stringify({ "openai-codex": { apiKey: "$NOVEO_SIGNIN_OPENAI" } }) });
    assert.deepEqual(json(f).providers["openai-codex"], { other: 3, apiKey: "$NOVEO_SIGNIN_OPENAI" });
    // A key the person set is theirs; an entry Noveo emptied goes.
    writeFileSync(f, JSON.stringify({ providers: { "openai-codex": { apiKey: "sk-theirs" } } }));
    run(PI_SIGNINS, [], { HOME: h.dir, input: "{}" });
    assert.deepEqual(json(f).providers, { "openai-codex": { apiKey: "sk-theirs" } });
    writeFileSync(f, JSON.stringify({ providers: { "openai-codex": { apiKey: "$NOVEO_SIGNIN_OPENAI" } } }));
    run(PI_SIGNINS, [], { HOME: h.dir, input: "{}" });
    assert.deepEqual(json(f).providers, {});
    // PI_CODING_AGENT_DIR wins over HOME, and an unreadable file starts again.
    const other = join(h.dir, "agent2");
    mkdirSync(other);
    writeFileSync(join(other, "models.json"), "nope");
    run(PI_SIGNINS, [], { HOME: h.dir, input: JSON.stringify({ "noveo-a": {} }), env: { PI_CODING_AGENT_DIR: other } });
    assert.deepEqual(json(join(other, "models.json")), { providers: { "noveo-a": {} } });
  } finally { h.done(); }
});

test("missing packages: listed by name, scoped ones too, none when all are there", opts, () => {
  const h = home();
  try {
    writeFileSync(join(h.dir, "package.json"), JSON.stringify({ dependencies: { react: "19.0.0", "@scope/ui": "1.0.0" }, devDependencies: { vite: "8.0.0" } }));
    mkdirSync(join(h.dir, "node_modules/react"), { recursive: true });
    writeFileSync(join(h.dir, "node_modules/react/package.json"), "{}");
    assert.deepEqual(run(MISSING_DEPS, [], { HOME: h.dir }).trim().split("\n").sort(), ["@scope/ui", "vite"]);
    for (const n of ["@scope/ui", "vite"]) { mkdirSync(join(h.dir, "node_modules", n), { recursive: true }); writeFileSync(join(h.dir, "node_modules", n, "package.json"), "{}"); }
    assert.equal(run(MISSING_DEPS, [], { HOME: h.dir }), "");
    writeFileSync(join(h.dir, "package.json"), JSON.stringify({ name: "x" }));
    assert.equal(run(MISSING_DEPS, [], { HOME: h.dir }), "");
  } finally { h.done(); }
});
