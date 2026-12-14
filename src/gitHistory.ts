// The project's history as a git repository in the app folder: a commit per agent turn,
// diffs, and restores. git is the guest's own (scripts/bake-disk.mjs installs it), so a
// project keeps its history in its saved files (.git travels with the project's tar) and a
// download or a push has it too. Everything here goes through `Git`, a runner of git's
// command line, so scripts/git-history.test.mjs drives the same code with the host's git.

type GitRun = (args: string[], input?: string) => Promise<{ code: number; stdout: Uint8Array; stderr: string }>;
export type GitHost = {
  git: GitRun;
  /** App-relative text files (null when missing). */
  read(path: string): Promise<string | null>;
  write(path: string, text: string): Promise<void>;
};

export type Commit = { sha: string; short: string; time: number; subject: string };

const dec = new TextDecoder();
async function out(h: GitHost, args: string[], input?: string): Promise<string> {
  const r = await h.git(args, input);
  if (r.code !== 0) throw new Error(r.stderr.trim().split("\n").at(-1) || `git ${args[0]} failed`);
  return dec.decode(r.stdout);
}

/** Commits are the harness's: a fixed author, no signing, and no hooks of the project's. */
const AS_NOVEO = ["-c", "user.name=Noveo", "-c", "user.email=noveo@localhost", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null"];

/** What a project's .gitignore must keep out: dependencies, build output, and the secrets file. */
const IGNORED: { line: string; same: string[] }[] = [
  { line: "node_modules/", same: ["node_modules", "/node_modules", "/node_modules/", "node_modules/"] },
  { line: ".next/", same: [".next", "/.next", "/.next/", ".next/"] },
  { line: ".env*.local", same: [".env*.local", ".env.local", "/.env.local", ".env*", ".env"] },
];
const EXTRA = ["*.tsbuildinfo", "next-env.d.ts", ".DS_Store"];

/** The .gitignore with whatever of IGNORED it lacks added at its end, or null when it has them all. */
export function withIgnores(current: string | null): string | null {
  const have = new Set((current ?? "").split(/\r?\n/).map((l) => l.trim()));
  const missing = IGNORED.filter((i) => !i.same.some((s) => have.has(s))).map((i) => i.line);
  if (!missing.length) return null;
  if (current === null) return [...missing, ...EXTRA].join("\n") + "\n";
  return current + (current.endsWith("\n") || !current ? "" : "\n") + missing.join("\n") + "\n";
}

/**
 * On opening a project: a repository in the app folder (git init when it has none), a
 * .gitignore that keeps out node_modules, .next and .env*.local, and a first commit.
 * Returns false when git isn't there (an older disk).
 */
export async function ensureRepo(h: GitHost): Promise<boolean> {
  const v = await h.git(["--version"]).catch(() => null);
  if (!v || v.code !== 0) return false;
  const gi = await h.read(".gitignore");
  const next = withIgnores(gi);
  if (next !== null) await h.write(".gitignore", next);
  // The app folder's own repository, not one around it.
  const dir = await h.git(["rev-parse", "--git-dir"]);
  if (dir.code !== 0 || dec.decode(dir.stdout).trim() !== ".git") await out(h, ["init", "-q", "-b", "main"]);
  // A secrets file committed before it was ignored leaves the index (the file itself stays).
  await h.git(["rm", "-q", "--cached", "--ignore-unmatch", "--", ".env.local"]);
  const head = await h.git(["rev-parse", "-q", "--verify", "HEAD"]);
  if (head.code !== 0) await commitAll(h, "Start");
  return true;
}

/** Commits everything that changed (git add -A); returns the commit, or null when nothing did. */
export async function commitAll(h: GitHost, message: string): Promise<Commit | null> {
  await out(h, ["add", "-A"]);
  const staged = await h.git(["diff", "--cached", "--quiet"]);
  const head = await h.git(["rev-parse", "-q", "--verify", "HEAD"]);
  if (staged.code === 0 && head.code === 0) return null;
  await out(h, [...AS_NOVEO, "commit", "-q", "--allow-empty", "--no-verify", "-F", "-"], message.trim() || "Changes");
  return (await log(h, 1))[0] ?? null;
}

/** A turn's commit message: the agent's closing summary for the subject, the request in the body. */
export function turnMessage(prompt: string, reply: string): string {
  const sentence = (t: string) => t.replace(/[`*_#>]/g, "").replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s/)[0] ?? "";
  const cut = (t: string, n: number) => (t.length <= n ? t : t.slice(0, n - 1).replace(/\s+\S*$/, "") + "…");
  const subject = cut(sentence(reply) || sentence(prompt) || "Changes", 72);
  const asked = prompt.trim() ? `\n\nAsked: ${cut(prompt.replace(/\s+/g, " ").trim(), 600)}` : "";
  return subject + asked;
}

/** The newest commits first. */
export async function log(h: GitHost, n = 50): Promise<Commit[]> {
  const r = await h.git(["log", `-n${n}`, "--format=%H%x1f%h%x1f%ct%x1f%s"]);
  if (r.code !== 0) return []; // no commits yet
  return dec.decode(r.stdout).split("\n").filter(Boolean).map((l) => {
    const [sha, short, time, subject] = l.split("\x1f") as [string, string, string, string]; // the four fields --format asks for
    return { sha, short, time: Number(time) * 1000, subject };
  });
}

/** A commit-ish from the agent, checked: a sha, HEAD~2, a branch. Throws with a short reason. */
async function resolve(h: GitHost, ref: string): Promise<string> {
  const r = await h.git(["rev-parse", "-q", "--verify", "--end-of-options", `${ref}^{commit}`]);
  if (r.code !== 0) throw new Error(`${ref} is not a commit here (log lists them).`);
  return dec.decode(r.stdout).trim();
}

const MAX_DIFF = 30_000;

/**
 * What changed since a commit (`ref`) or since `turns` turns ago (1: this turn so far, 2: the
 * last turn too...), the uncommitted work included: a stat, then the patch (capped).
 */
export async function diffSince(h: GitHost, opts: { ref?: string; turns?: number; path?: string }): Promise<string> {
  const turns = Math.max(1, Math.floor(opts.turns ?? 1));
  const base = await resolve(h, opts.ref?.trim() || (turns === 1 ? "HEAD" : `HEAD~${turns - 1}`));
  // New files show in the diff too (intent to add: nothing is staged).
  await h.git(["add", "-N", "."]);
  const paths = opts.path ? ["--", opts.path] : [];
  const stat = await out(h, ["diff", "--stat=100", base, ...paths]);
  if (!stat.trim()) return `No changes since ${base.slice(0, 7)}.`;
  let patch = await out(h, ["diff", "--no-color", "-U3", base, ...paths]);
  if (patch.length > MAX_DIFF) patch = patch.slice(0, MAX_DIFF) + `\n… (cut at ${MAX_DIFF} characters; pass path for one file)`;
  return `Since ${base.slice(0, 7)}:\n${stat}\n${patch}`;
}

/**
 * Puts the app's files back as they were at `ref`: files added since are removed, and the
 * restore is a new commit (after one for any uncommitted work), so nothing in the history is
 * lost: restore again to undo it.
 * Returns the paths that changed.
 */
export async function restore(h: GitHost, ref: string, message?: string): Promise<{ commit: Commit | null; changed: string[] }> {
  const sha = await resolve(h, ref);
  const subject = (await out(h, ["log", "-1", "--format=%s", sha])).trim();
  // Work not yet committed is committed first, so the restore can be undone too. It also puts files
  // added since in the index, so read-tree removes them.
  await commitAll(h, `Before restoring ${sha.slice(0, 7)}`);
  const changed = (await out(h, ["diff", "--name-only", sha, "HEAD"])).split("\n").filter(Boolean);
  await out(h, ["read-tree", "-u", "--reset", sha]);
  const commit = await commitAll(h, message?.trim() || `Restore ${sha.slice(0, 7)}: ${subject}`);
  return { commit, changed };
}

/**
 * A commit's files as text, read in one call (`git cat-file --batch`). Its output is git's own
 * framing, "<oid> blob <size>\n<bytes>\n" per object, parsed by size here (no library reads it).
 */
export async function filesAt(h: GitHost, ref: string): Promise<Map<string, string>> {
  const sha = await resolve(h, ref);
  const names = (await out(h, ["ls-tree", "-r", "--name-only", "-z", sha])).split("\0").filter(Boolean);
  const files = new Map<string, string>();
  if (!names.length) return files;
  const r = await h.git(["cat-file", "--batch"], names.map((n) => `${sha}:${n}`).join("\n") + "\n");
  const b = r.stdout;
  let at = 0;
  for (const name of names) {
    const nl = b.indexOf(10, at);
    if (nl < 0) break;
    const head = dec.decode(b.subarray(at, nl)).split(" ");
    at = nl + 1;
    if (head[1] === "missing") continue;
    const size = Number(head[2]);
    files.set(name, dec.decode(b.subarray(at, at + size)));
    at += size + 1;
  }
  return files;
}

/** One file a version changed, for the Versions panel. */
export type Change = { path: string; status: "added" | "changed" | "removed"; added: number; removed: number; binary: boolean };

/** git's empty tree, the "before" of a project's first commit. */
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

/** The commit before `sha`, or the empty tree for the first one. */
async function parentOf(h: GitHost, sha: string): Promise<string> {
  const r = await h.git(["rev-parse", "-q", "--verify", `${sha}^`]);
  return r.code === 0 ? dec.decode(r.stdout).trim() : EMPTY_TREE;
}

/**
 * The files a commit changed (against its parent), or with `ref` null the work not yet
 * committed (against HEAD, new files included). Renames show as a removal and an addition.
 */
export async function changesIn(h: GitHost, ref: string | null): Promise<Change[]> {
  if (ref === null) {
    const head = await h.git(["rev-parse", "-q", "--verify", "HEAD"]);
    if (head.code !== 0) return [];
    return changesSince(h, "HEAD");
  }
  const sha = await resolve(h, ref);
  return changesOf(h, [await parentOf(h, sha), sha]);
}

/** The files that differ between a commit and the working tree (new files included): Compare. */
export async function changesSince(h: GitHost, ref: string): Promise<Change[]> {
  const sha = await resolve(h, ref);
  await h.git(["add", "-N", "."]);
  return changesOf(h, [sha]);
}

async function changesOf(h: GitHost, range: string[]): Promise<Change[]> {
  const [num, names] = await Promise.all([
    out(h, ["diff", "--no-renames", "--numstat", "-z", ...range]),
    out(h, ["diff", "--no-renames", "--name-status", "-z", ...range]),
  ]);
  const status = new Map<string, Change["status"]>();
  const n = names.split("\0");
  for (let i = 0; i + 1 < n.length; i += 2) status.set(n[i + 1]!, n[i] === "A" ? "added" : n[i] === "D" ? "removed" : "changed");
  return num.split("\0").filter(Boolean).map((line) => {
    const [a, r, ...rest] = line.split("\t");
    const path = rest.join("\t");
    const binary = a === "-";
    return { path, status: status.get(path) ?? "changed", added: binary ? 0 : Number(a), removed: binary ? 0 : Number(r), binary };
  });
}

/** Both sides of one file in `changesIn(ref)`: before and after (null where it didn't exist). */
export async function sidesOf(h: GitHost, ref: string | null, path: string): Promise<{ before: string | null; after: string | null }> {
  const blob = async (rev: string) => {
    if (rev === EMPTY_TREE) return null;
    const r = await h.git(["cat-file", "blob", `${rev}:${path}`]);
    return r.code === 0 ? dec.decode(r.stdout) : null;
  };
  if (ref === null) return { before: await blob("HEAD"), after: await h.read(path) };
  const sha = await resolve(h, ref);
  return { before: await blob(await parentOf(h, sha)), after: await blob(sha) };
}

// --- directions: other ways to take the project, side by side ---------------------------------
// A direction is a local branch. Its name in the UI is the branch's description
// (branch.<name>.description), so a rename never moves a ref; the branch name is a slug made
// once. The main line is `main` (`master` in a project made elsewhere). Switching works like
// restore: uncommitted work is committed first, then read-tree puts the other tip's files in
// place, so nothing is ever lost. Turns commit to HEAD, which is the current direction.

export type Direction = { name: string; label: string; current: boolean; main: boolean; tip: Commit };

/** What the main line is called in the UI. */
const MAIN_LABEL = "Main";

/** The branch HEAD is on, or null when it is on none. */
async function currentBranch(h: GitHost): Promise<string | null> {
  const r = await h.git(["symbolic-ref", "-q", "--short", "HEAD"]);
  return r.code === 0 ? dec.decode(r.stdout).trim() : null;
}

async function hasBranch(h: GitHost, name: string): Promise<boolean> {
  return (await h.git(["show-ref", "-q", "--verify", `refs/heads/${name}`])).code === 0;
}

/** The main line: main, else master, else the branch HEAD is on. */
async function mainBranch(h: GitHost): Promise<string> {
  for (const b of ["main", "master"]) if (await hasBranch(h, b)) return b;
  return (await currentBranch(h)) ?? "main";
}

/** Every direction, the main line first, then the newest. */
export async function directions(h: GitHost): Promise<Direction[]> {
  const refs = await out(h, ["for-each-ref", "--format=%(refname:short)%1f%(objectname)%1f%(objectname:short)%1f%(committerdate:raw)%1f%(contents:subject)", "refs/heads"]);
  const desc = await h.git(["config", "--get-regexp", "^branch\\..*\\.description$"]);
  const cur = await currentBranch(h);
  const main = await mainBranch(h);
  const labels = new Map<string, string>();
  if (desc.code === 0) {
    for (const line of dec.decode(desc.stdout).split("\n")) {
      const m = line.match(/^branch\.(.+)\.description (.*)$/);
      if (m) labels.set(m[1]!, m[2]!.trim());
    }
  }
  const list = refs.split("\n").filter(Boolean).map((l): Direction => {
    const [name, sha, short, time, subject] = l.split("\x1f") as [string, string, string, string, string]; // the five fields --format asks for
    const isMain = name === main;
    return { name, label: isMain ? MAIN_LABEL : labels.get(name) || name, current: name === cur, main: isMain, tip: { sha, short, time: parseInt(time, 10) * 1000, subject } };
  });
  return list.sort((a, b) => Number(b.main) - Number(a.main) || b.tip.time - a.tip.time || a.name.localeCompare(b.name));
}

/** A direction by its branch name or its label (what the agent passes), checked. */
async function find(h: GitHost, nameOrLabel: string, all?: Direction[]): Promise<Direction> {
  all ??= await directions(h);
  const want = nameOrLabel.trim();
  const d = all.find((x) => x.name === want) ?? all.find((x) => x.label.toLowerCase() === want.toLowerCase());
  if (!d) throw new Error(`No direction called "${want}".`);
  return d;
}

/** A branch name from a label: a slug, unique among the branches. */
async function slugFor(h: GitHost, label: string): Promise<string> {
  const base = label.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "") || "direction";
  for (let i = 1; ; i++) {
    const name = i === 1 ? base : `${base}-${i}`;
    if (name !== "main" && name !== "master" && name !== "head" && !(await hasBranch(h, name))) return name;
  }
}

/** A label as one short line (no leading dash, which git config would read as an option). */
const cleanLabel = (label: string) => label.replace(/\s+/g, " ").trim().replace(/^-+\s*/, "").slice(0, 60).trim();

const taken = (all: Direction[], label: string, except?: string) => all.some((d) => d.name !== except && d.label.toLowerCase() === label.toLowerCase());

/** Keeps a commit reachable under refs/noveo/ (no branch lists it), so nothing is ever lost. */
async function setAside(h: GitHost, name: string, sha: string) {
  await out(h, ["update-ref", `refs/noveo/set-aside/${name}-${Date.now()}`, sha]);
}

/** Paths that differ between two commits. */
async function namesBetween(h: GitHost, a: string, b: string): Promise<string[]> {
  if (a === b) return [];
  return (await out(h, ["diff", "--name-only", "--no-renames", a, b])).split("\n").filter(Boolean);
}

/** The work tree, index and HEAD on `branch`'s tip (after settle left nothing uncommitted). */
async function moveTo(h: GitHost, branch: string): Promise<string[]> {
  const from = await resolve(h, "HEAD");
  const to = await resolve(h, `refs/heads/${branch}`);
  const changed = await namesBetween(h, from, to);
  if (from !== to) await out(h, ["read-tree", "-u", "--reset", to]);
  await out(h, ["symbolic-ref", "HEAD", `refs/heads/${branch}`]);
  return changed;
}

/** Uncommitted work into the current direction, and a detached HEAD set aside before leaving it. */
async function settle(h: GitHost, message: string) {
  await commitAll(h, message);
  if (!(await currentBranch(h))) await setAside(h, "detached", await resolve(h, "HEAD"));
}

/** Switches to a direction (branch name or label). Returns the paths that changed. */
export async function switchDirection(h: GitHost, nameOrLabel: string): Promise<{ direction: Direction; changed: string[] }> {
  const d = await find(h, nameOrLabel);
  if (d.current) return { direction: d, changed: [] };
  await settle(h, `Before switching to ${d.label}`);
  const changed = await moveTo(h, d.name);
  return { direction: { ...d, current: true }, changed };
}

/** A new direction from any version (`ref`, a commit), switched to. Without a label: "Direction 2"... */
export async function startDirection(h: GitHost, ref: string, label?: string): Promise<{ direction: Direction; changed: string[] }> {
  const sha = await resolve(h, ref);
  const all = await directions(h);
  let name = cleanLabel(label ?? "");
  if (!name) for (let i = all.length + 1; !name || taken(all, name); i++) name = `Direction ${i}`;
  if (taken(all, name)) throw new Error(`There is already a direction called "${name}".`);
  const branch = await slugFor(h, name);
  await settle(h, `Before trying ${name}`);
  await out(h, ["branch", "--no-track", branch, sha]);
  await out(h, ["config", `branch.${branch}.description`, name]);
  const changed = await moveTo(h, branch);
  return { direction: await find(h, branch), changed };
}

/** A new name for a direction. The main line keeps its own. */
export async function renameDirection(h: GitHost, nameOrLabel: string, label: string): Promise<Direction> {
  const all = await directions(h);
  const d = await find(h, nameOrLabel, all);
  if (d.main) throw new Error("The main line keeps its name.");
  const next = cleanLabel(label);
  if (!next) throw new Error("Give it a name.");
  if (taken(all, next, d.name)) throw new Error(`There is already a direction called "${next}".`);
  await out(h, ["config", `branch.${d.name}.description`, next]);
  return { ...d, label: next };
}

/** Removes a direction, never the current one or the main line. Its versions stay reachable (setAside). */
export async function removeDirection(h: GitHost, nameOrLabel: string): Promise<void> {
  const d = await find(h, nameOrLabel);
  if (d.current) throw new Error("Switch to another direction first.");
  if (d.main) throw new Error("The main line can't be removed.");
  await setAside(h, d.name, d.tip.sha);
  await out(h, ["branch", "-D", d.name]);
}

/**
 * "Keep this one": the direction's files become the main line's, and the main line is current.
 * Main only ever moves forward: a fast-forward when main hasn't moved since the direction left
 * it, else a merge commit whose files are exactly the direction's (its tree, with main and the
 * direction as parents: the `-s theirs` git doesn't have). Pointing main at the direction
 * instead would rewrite main: a project pushed to GitHub would need a force push, and main's
 * own versions would hang off no branch. With the merge, every version of both lines stays in
 * main's history, nothing can conflict, and the direction's branch can go.
 */
export async function keepDirection(h: GitHost, nameOrLabel: string): Promise<{ commit: Commit | null; changed: string[] }> {
  const d = await find(h, nameOrLabel);
  if (d.main) throw new Error("This is already the main line.");
  await settle(h, `Before keeping ${d.label}`);
  const main = await mainBranch(h);
  const tip = await resolve(h, `refs/heads/${d.name}`);
  const base = await resolve(h, `refs/heads/${main}`);
  const ff = (await h.git(["merge-base", "--is-ancestor", base, tip])).code === 0;
  let commit: Commit | null = null;
  let next = tip;
  if (!ff) {
    const subject = `Kept ${d.label}`;
    next = (await out(h, [...AS_NOVEO, "commit-tree", `${tip}^{tree}`, "-p", base, "-p", tip, "-F", "-"], subject)).trim();
    commit = { sha: next, short: next.slice(0, 7), time: Date.now(), subject };
  }
  const from = await resolve(h, "HEAD");
  const changed = await namesBetween(h, from, next);
  // Main moves only if it is still where it was read (update-ref's old value).
  await out(h, ["update-ref", "-m", `keep ${d.name}`, `refs/heads/${main}`, next, base]);
  if (from !== next) await out(h, ["read-tree", "-u", "--reset", next]);
  await out(h, ["symbolic-ref", "HEAD", `refs/heads/${main}`]);
  // Its versions are main's now: the branch goes (-d refuses unless main has them all).
  await out(h, ["branch", "-d", d.name]);
  return { commit, changed };
}

/** The files that differ between two directions' newest versions (`a` before, `b` after). */
export async function compareDirections(h: GitHost, a: string, b: string): Promise<Change[]> {
  const all = await directions(h);
  const [x, y] = [await find(h, a, all), await find(h, b, all)];
  return changesOf(h, [x.tip.sha, y.tip.sha]);
}

/** One file in two directions' newest versions (null where it doesn't exist). */
export async function sidesBetween(h: GitHost, a: string, b: string, path: string): Promise<{ before: string | null; after: string | null }> {
  const all = await directions(h);
  const [x, y] = [await find(h, a, all), await find(h, b, all)];
  const blob = async (sha: string) => {
    const r = await h.git(["cat-file", "blob", `${sha}:${path}`]);
    return r.code === 0 ? dec.decode(r.stdout) : null;
  };
  return { before: await blob(x.tip.sha), after: await blob(y.tip.sha) };
}
