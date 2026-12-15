// GitHub for the factory, from the tab alone: Noveo runs no servers, so everything here is
// the browser's own fetch to what GitHub serves with CORS.
//
// - Connect: the visitor's own GitHub App (src/githubApp.ts: made from a manifest, installed on
//   the repositories they pick), or a pasted fine-grained token checked against /user. Either
//   is kept in this browser (IndexedDB) only. With the Noveo Network extension or a paired
//   Noveo Relay, also GitHub's device code sign-in (src/githubSignIn.ts): github.com/login/*
//   has no CORS, so those two requests go through them; its token is kept like a pasted one.
// - The API is Octokit (@octokit/rest) on api.github.com, which allows CORS.
// - Import: the git tree API lists a commit's files; each file comes from the blobs API (with
//   a token) or raw.githubusercontent.com (a public repository, no token, no API quota).
//   git's smart HTTP on github.com and codeload's tarballs have no CORS, so there is no clone
//   and no .git: the project remembers the repository, branch and commit it came from.
// - Push: one commit through the git data API (a tree with every file, text inline, binary
//   files as blobs), parented on the branch's head, then the branch moved to it. It refuses
//   when the branch has commits the project didn't start from, unless asked to push anyway.
// - Pull request: after a push, one from that branch into the default one (pulls.create), or the
//   open one already there (src/githubPullRequest.ts).
import type { Octokit } from "@octokit/rest";
import { kv } from "@/ui/kv";
import type { GithubApp } from "@/githubApp";
import type { SignInTab } from "@/ui/signInTab";
import type { Grant, PullsApi } from "@/githubPull";

export { parseRepo } from "./githubRepo";

export type GithubAccount = { login: string; name: string | null; avatarUrl: string; id: number };
/** A pasted token, or the visitor's GitHub App and (once they've picked repositories) its installation. */
type Saved =
  | { token: string; account: GithubAccount; scopes?: string; app?: undefined; signedIn?: boolean }
  | { app: GithubApp; installationId: number | null; account: GithubAccount; token?: undefined };

const KEY = "github.credentials";

let cached: Saved | null | undefined;
const listeners = new Set<() => void>();
const changed = () => { for (const l of listeners) l(); };
export const onGithubChange = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

export async function loadGithub(): Promise<Saved | null> {
  if (cached === undefined) cached = (await kv.get<Saved>(KEY).catch(() => undefined)) ?? null;
  return cached;
}

/** How GitHub is connected: the visitor's app (and whether it has repositories yet), a token, or not at all. */
export type GithubMode = { kind: "app"; app: GithubApp; installationId: number | null } | { kind: "token"; signedIn: boolean } | null;
export const githubMode = (): GithubMode =>
  cached?.app ? { kind: "app", app: cached.app, installationId: cached.installationId } : cached ? { kind: "token", signedIn: !!cached.signedIn } : null;

/**
 * An Octokit with the saved token or the app's installation (null: anonymous; with neither: public data only, 60
 * requests an hour). Loaded on first use, not with the page; the installation's one is kept,
 * since it holds the installation token it renews.
 */
let OctokitClass: Promise<typeof Octokit> | undefined;
let appClient: { key: string; ok: Promise<Octokit> } | null = null;
const octokit = async (withToken?: string | null) => {
  if (withToken === undefined && cached?.app && cached.installationId) {
    const key = `${cached.app.id}:${cached.installationId}`;
    if (appClient?.key !== key) {
      const { app, installationId } = cached;
      appClient = { key, ok: import("@/githubApp").then((m) => m.installationOctokit(app, installationId)) };
    }
    return appClient.ok;
  }
  const C = await (OctokitClass ??= import("@octokit/rest").then((m) => m.Octokit));
  return new C({ auth: withToken === null ? undefined : withToken ?? cached?.token ?? undefined });
};
/** GitHub's HTTP status of a failed call (Octokit's RequestError, an "HttpError" with a status), if it was one. */
export const statusOf = (e: unknown) => {
  const x = e as { name?: string; status?: unknown } | null;
  return x && x.name === "HttpError" && typeof x.status === "number" ? x.status : undefined;
};

/** Connects with a pasted token (fine-grained or classic), checked against /user first. */
export async function signInWithToken(t: string): Promise<GithubAccount> {
  t = t.trim();
  if (!/^(github_pat_|ghp_|gho_|ghu_)[A-Za-z0-9_]+$/.test(t)) throw new Error("That doesn't look like a GitHub token (github_pat_…, ghp_…).");
  return saveToken(t, false);
}

/**
 * GitHub's device code sign-in (src/githubSignIn.ts), inside the click: `tab` goes to GitHub's
 * code page, `onCode` shows the code. Needs the extension or a paired Relay.
 */
export async function signInWithDevice(tab: SignInTab, signal: AbortSignal, onCode: (code: string) => void): Promise<GithubAccount> {
  const { githubDeviceToken } = await import("@/githubSignIn");
  return saveToken(await githubDeviceToken(tab, signal, onCode), true);
}

async function saveToken(t: string, signedIn: boolean): Promise<GithubAccount> {
  let r;
  try {
    r = await (await octokit(t)).rest.users.getAuthenticated();
  } catch (e) {
    throw statusOf(e) === 401 ? new Error("GitHub did not accept that token.") : e;
  }
  const u = r.data;
  cached = { token: t, account: { login: u.login, name: u.name ?? null, avatarUrl: u.avatar_url, id: u.id }, scopes: r.headers["x-oauth-scopes"], ...(signedIn ? { signedIn } : {}) };
  await kv.set(KEY, cached);
  changed();
  return cached.account;
}

/**
 * Step 1 of the app: GitHub creates the visitor's app (in a popup, inside the click), and it is
 * kept here. Step 2, installApp, gives it repositories.
 */
export async function connectApp(signal?: AbortSignal): Promise<GithubAccount> {
  const m = await import("@/githubApp");
  // The app from before a Disconnect, if GitHub still has it: no second app, and its install is found again.
  const kept = await kv.get<KeptApp>(KEPT_KEY).catch(() => undefined);
  if (kept) {
    const installationId = await m.findInstallation(kept.app).catch((e) => (statusOf(e) === 401 || statusOf(e) === 404 ? undefined : null));
    if (installationId !== undefined) {
      cached = { app: kept.app, installationId, account: kept.account };
      await kv.set(KEY, cached);
      await kv.del(KEPT_KEY);
      changed();
      return cached.account;
    }
    await kv.del(KEPT_KEY); // deleted on GitHub: make a new one
  }
  const app = await m.createApp(signal);
  // The owner's display name is public; without it the login stands in.
  const name = await (await octokit(null)).rest.users.getByUsername({ username: app.owner.login }).then((r) => r.data.name ?? null, () => null);
  cached = { app, installationId: null, account: { login: app.owner.login, name, avatarUrl: app.owner.avatarUrl, id: app.owner.id } };
  await kv.set(KEY, cached);
  changed();
  return cached.account;
}

/** Step 2 of the app: the visitor picks repositories on GitHub (a popup, inside the click). */
export async function installApp(signal?: AbortSignal): Promise<void> {
  if (!cached?.app) throw new Error("Create the GitHub app first.");
  const installationId = await (await import("@/githubApp")).installApp(cached.app, signal);
  cached = { ...cached, installationId };
  await kv.set(KEY, cached);
  changed();
}

/** An install whose return was missed (the window closed early): look it up. True when found. */
export async function findAppInstall(): Promise<boolean> {
  if (!cached?.app) return false;
  if (cached.installationId) return true;
  const id = await (await import("@/githubApp")).findInstallation(cached.app).catch(() => null);
  if (!id) return false;
  cached = { ...cached, installationId: id };
  await kv.set(KEY, cached);
  changed();
  return true;
}

/**
 * A bearer token for code that calls GitHub without Octokit: the pasted token, or an
 * installation token from the app (an hour's, renewed by auth-app). Null when not connected.
 */
export async function githubToken(): Promise<string | null> {
  const s = await loadGithub();
  if (!s) return null;
  if (s.token) return s.token;
  if (!s.app || !s.installationId) return null;
  const a = (await (await octokit()).auth({ type: "installation" })) as { token?: string };
  return a.token ?? null;
}

/** A disconnected app, kept in this browser: GitHub gives out its key only once, when it's made. */
type KeptApp = { app: GithubApp; account: GithubAccount };
const KEPT_KEY = "github.keptApp";
/** Whether Connect will reuse an app from before (rather than make one). */
export const hasKeptApp = () => kv.get<KeptApp>(KEPT_KEY).then((k) => !!k, () => false);

export async function disconnect() {
  if (cached?.app) await kv.set(KEPT_KEY, { app: cached.app, account: cached.account } satisfies KeptApp);
  cached = null;
  appClient = null;
  await kv.del(KEY);
  changed();
}

// --- repositories ----------------------------------------------------------------------------
export type Repo = { owner: string; name: string; fullName: string; private: boolean; description: string | null; htmlUrl: string; updatedAt: string; defaultBranch: string };
type ApiRepo = { owner: { login: string }; full_name: string; name: string; private: boolean; description: string | null; html_url: string; pushed_at?: string | null; updated_at?: string | null; default_branch: string };
const toRepo = (r: ApiRepo): Repo => ({ owner: r.owner.login, name: r.name, fullName: r.full_name, private: r.private, description: r.description, htmlUrl: r.html_url, updatedAt: r.pushed_at ?? r.updated_at ?? "", defaultBranch: r.default_branch });

/** The user's repositories (their own, collaborations and organisations'), most recently pushed first; at most 300. With the app: the ones it was given. */
export async function listRepos(): Promise<Repo[]> {
  const ok = await octokit();
  let pages = 0;
  if (cached?.app) {
    if (!cached.installationId) return [];
    const all = await ok.paginate(ok.rest.apps.listReposAccessibleToInstallation, { per_page: 100 }, (res, done) => {
      if (++pages >= 3) done();
      return res.data;
    });
    return all.map(toRepo).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  const all = await ok.paginate(ok.rest.repos.listForAuthenticatedUser, { per_page: 100, sort: "pushed" }, (res, done) => {
    if (++pages >= 3) done();
    return res.data;
  });
  return all.map(toRepo);
}

/** One repository (a public one needs no token). */
export async function getRepo(owner: string, name: string): Promise<Repo> {
  return toRepo((await (await octokit()).rest.repos.get({ owner, repo: name })).data);
}

/** A new repository for the user, with a first commit (the git data API can't write to an empty one). */
export async function createRepo(name: string, priv: boolean, description?: string): Promise<Repo> {
  if (cached?.app) throw new Error("Make the repository on GitHub, then add it to your Noveo app.");
  return toRepo((await (await octokit()).rest.repos.createForAuthenticatedUser({ name, private: priv, description, auto_init: true })).data);
}

// --- which repository a project came from --------------------------------------------------------
export type Link = { owner: string; name: string; branch: string; sha: string };
const linkKey = (projectId: string) => `github.link.${projectId}`;
export const getLink = (projectId: string) => kv.get<Link>(linkKey(projectId)).catch(() => undefined);
export const setLink = (projectId: string, link: Link) => kv.set(linkKey(projectId), link);

// --- import ------------------------------------------------------------------------------------
/** Runs `fn` over `items`, `n` at a time. */
async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]!); }
  }));
  return out;
}

export type RepoFile = { path: string; size: number; sha: string };

/** The files of a branch (default: the repository's default branch), and the commit they are at. */
export async function repoTree(owner: string, name: string, branch?: string) {
  const ok = await octokit();
  const ref = branch ?? (await getRepo(owner, name)).defaultBranch;
  const commit = (await ok.rest.repos.getCommit({ owner, repo: name, ref })).data.sha;
  const tree = (await ok.rest.git.getTree({ owner, repo: name, tree_sha: commit, recursive: "true" })).data;
  const files: RepoFile[] = tree.tree.filter((e) => e.type === "blob" && e.path && e.sha).map((e) => ({ path: e.path, size: e.size ?? 0, sha: e.sha }));
  return { branch: ref, sha: commit, files, truncated: tree.truncated };
}

/** The bytes of each file: the blobs API with a token, raw.githubusercontent.com without one. */
export async function fetchFiles(owner: string, name: string, commit: string, files: RepoFile[], progress: (done: number) => void): Promise<Map<string, Uint8Array>> {
  const ok = await octokit();
  const out = new Map<string, Uint8Array>();
  let done = 0;
  await pool(files, 8, async (f) => {
    let bytes: Uint8Array;
    if (cached) {
      const b = (await ok.rest.git.getBlob({ owner, repo: name, file_sha: f.sha })).data;
      bytes = Uint8Array.from(atob(b.content.replace(/\n/g, "")), (c) => c.charCodeAt(0));
    } else {
      const r = await fetch(`https://raw.githubusercontent.com/${owner}/${name}/${commit}/${f.path.split("/").map(encodeURIComponent).join("/")}`);
      if (!r.ok) throw new Error(`${f.path}: raw.githubusercontent.com answered ${r.status}`);
      bytes = new Uint8Array(await r.arrayBuffer());
    }
    out.set(f.path, bytes);
    progress(++done);
  });
  return out;
}

// --- push --------------------------------------------------------------------------------------
export class BehindError extends Error {
  constructor(readonly head: string) { super("The branch has commits this project didn't start from."); }
}

const utf8 = new TextDecoder("utf-8", { fatal: true });
const base64 = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };

/** The newest commit on a branch, or null when it doesn't exist (or the repository is empty). */
export async function branchHead(owner: string, name: string, branch: string): Promise<string | null> {
  try {
    return (await (await octokit()).rest.git.getRef({ owner, repo: name, ref: `heads/${branch}` })).data.object.sha;
  } catch (e) {
    if (statusOf(e) === 404 || statusOf(e) === 409) return null;
    throw e;
  }
}

/**
 * One commit with exactly `files` on `branch` (created from the default branch when missing).
 * `base` is the commit the project started from: if the branch has moved past it, BehindError,
 * unless `anyway`. Never the repository's default branch, and never a branch with commits the
 * project didn't come from (no `base`): someone's own files live there. Noveo saves on its own branch.
 */
export async function pushFiles(opts: { owner: string; name: string; branch: string; files: Map<string, Uint8Array>; message: string; base?: string; anyway?: boolean; log: (l: string) => void }) {
  const { owner, name: repo, branch, log } = opts;
  const ok = await octokit();
  let head: string | null = null;
  try {
    head = (await ok.rest.git.getRef({ owner, repo, ref: `heads/${branch}` })).data.object.sha;
  } catch (e) {
    if (statusOf(e) !== 404) throw e;
  }
  const { defaultBranch } = await getRepo(owner, repo);
  if (branch === defaultBranch) throw new Error(`Noveo doesn't save to ${defaultBranch}. It saves on a branch of its own.`);
  if (head && !opts.base) throw new Error(`${branch} in ${owner}/${repo} already has files. Save on a new branch instead.`);
  if (head && opts.base && head !== opts.base && !opts.anyway) throw new BehindError(head);
  const parent = head ?? (await ok.rest.git.getRef({ owner, repo, ref: `heads/${defaultBranch}` })).data.object.sha;

  // Text goes into the tree request itself; binary files are blobs first.
  const entries = await pool([...opts.files], 6, async ([path, bytes]) => {
    try {
      return { path, mode: "100644" as const, type: "blob" as const, content: utf8.decode(bytes) };
    } catch {
      const blob = (await ok.rest.git.createBlob({ owner, repo, content: base64(bytes), encoding: "base64" })).data.sha;
      return { path, mode: "100644" as const, type: "blob" as const, sha: blob };
    }
  });
  log(`Writing ${entries.length} files to ${owner}/${repo}…`);
  const tree = (await ok.rest.git.createTree({ owner, repo, tree: entries })).data.sha;
  // Through the app the committer is the app; the author is the visitor, as with a token.
  const me = cached?.app ? cached.account : null;
  const author = me ? { name: me.name ?? me.login, email: `${me.id}+${me.login}@users.noreply.github.com` } : undefined;
  const commit = (await ok.rest.git.createCommit({ owner, repo, message: opts.message, tree, parents: [parent], ...(author ? { author } : {}) })).data;
  if (head) await ok.rest.git.updateRef({ owner, repo, ref: `heads/${branch}`, sha: commit.sha, force: !!opts.anyway });
  else await ok.rest.git.createRef({ owner, repo, ref: `refs/heads/${branch}`, sha: commit.sha });
  log(`Pushed ${commit.sha.slice(0, 7)} to ${branch}.`);
  return { sha: commit.sha, url: `https://github.com/${owner}/${repo}/tree/${encodeURIComponent(branch)}` };
}

// --- pull requests (src/githubPullRequest.ts) ----------------------------------------------------
/** What the saved sign-in may do (src/githubPull.ts prBlocker): the app's installation permissions, or a token's scopes. */
export async function githubGrant(): Promise<Grant | null> {
  const s = await loadGithub();
  if (!s) return null;
  if (!s.app) return { kind: "token", fineGrained: s.token.startsWith("github_pat_"), ...(s.scopes !== undefined ? { scopes: s.scopes } : {}) };
  if (!s.installationId) return { kind: "app" };
  const a = (await (await octokit()).auth({ type: "installation" })) as { permissions?: Record<string, string> };
  return { kind: "app", ...(a.permissions ? { permissions: a.permissions } : {}) };
}

/** pulls.list and pulls.create on one repository, for openOrReuse. */
export async function pullsApi(owner: string, repo: string): Promise<PullsApi> {
  const ok = await octokit();
  return {
    list: async (head, base) => (await ok.rest.pulls.list({ owner, repo, head, base, state: "open", per_page: 1 })).data,
    create: async (p) => (await ok.rest.pulls.create({ owner, repo, ...p })).data,
  };
}
