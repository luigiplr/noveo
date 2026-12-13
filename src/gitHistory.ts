// The project's history as a git repository in the app folder: a commit per agent turn,
// diffs, and restores. git is the guest's own (scripts/bake-disk.mjs installs it), so a
// project keeps its history in its saved files (.git travels with the project's tar) and a
// download or a push has it too. Everything here goes through `Git`, a runner of git's
// command line, so scripts/git-history.test.mjs drives the same code with the host's git.

export type GitRun = (args: string[], input?: string) => Promise<{ code: number; stdout: Uint8Array; stderr: string }>;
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
    const [sha, short, time, subject] = l.split("\x1f");
    return { sha, short, time: Number(time) * 1000, subject };
  });
}

/** A commit-ish from the agent, checked: a sha, HEAD~2, a branch. Throws with a short reason. */
export async function resolve(h: GitHost, ref: string): Promise<string> {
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

/** The paths that differ between a commit and the working tree, with their line counts. */
export async function changedSince(h: GitHost, ref: string): Promise<{ path: string; added: number; removed: number }[]> {
  const sha = await resolve(h, ref);
  await h.git(["add", "-N", "."]);
  return (await out(h, ["diff", "--numstat", sha])).split("\n").filter(Boolean).map((l) => {
    const [a, r, ...p] = l.split("\t");
    return { path: p.join("\t"), added: Number(a) || 0, removed: Number(r) || 0 };
  });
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
  let range: string[];
  if (ref === null) {
    const head = await h.git(["rev-parse", "-q", "--verify", "HEAD"]);
    if (head.code !== 0) return [];
    await h.git(["add", "-N", "."]);
    range = ["HEAD"];
  } else {
    const sha = await resolve(h, ref);
    range = [await parentOf(h, sha), sha];
  }
  const [num, names] = await Promise.all([
    out(h, ["diff", "--no-renames", "--numstat", "-z", ...range]),
    out(h, ["diff", "--no-renames", "--name-status", "-z", ...range]),
  ]);
  const status = new Map<string, Change["status"]>();
  const n = names.split("\0");
  for (let i = 0; i + 1 < n.length; i += 2) status.set(n[i + 1], n[i] === "A" ? "added" : n[i] === "D" ? "removed" : "changed");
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
