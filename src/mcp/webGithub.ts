// GitHub links in web_fetch, read the way a developer would rather than as web pages:
// - a repository (github.com/o/r, or a /tree/<ref>/<dir> in it) is copied into Linux under
//   ~/repos, so the agent reads the real files with its own tools (ls, grep, read_file);
// - an issue or pull request becomes one markdown document: the thread, and a PR's changed files;
// - a file (/blob/<ref>/<path>) is read raw.
// All through GitHub's API and raw.githubusercontent.com, which allow browser requests, with the
// visitor's own GitHub token when they connected one (Settings): their private repos too, and a
// higher rate limit. The repo archive itself (codeload.github.com) allows only GitHub's own site,
// so it comes through Relay when that is paired, and file by file from the tree otherwise.
import { netFetch } from "@/net";
import { fromBase64, tar } from "./webWorker";

const API = "https://api.github.com";
const TIMEOUT_MS = 30_000;
/** Bigger than this (GitHub's size, KB) and a repo is summarised instead of copied, unless forced. */
const BIG_REPO_KB = 350 * 1024;
/** File by file: at most this many files and bytes, each file at most FILE_MAX. */
const TREE_FILES = 2500, TREE_BYTES = 60 * 2 ** 20, FILE_MAX = 2 * 2 ** 20;
/** What the agent has no use for in a copy fetched file by file. */
const SKIP = /(^|\/)(node_modules|\.git|vendor|dist|build|\.next|coverage)\/|\.(png|jpe?g|gif|webp|avif|ico|bmp|tiff?|mp4|mov|webm|mp3|wav|ogg|flac|zip|gz|tgz|bz2|xz|7z|rar|jar|woff2?|ttf|otf|eot|pdf|psd|ai|sketch|fig|wasm|so|dylib|dll|exe|bin|dat)$/i;
export const REPOS_DIR = "/home/user/repos";

export type GithubTarget =
  | { kind: "repo"; owner: string; repo: string; ref?: string; dir?: string }
  | { kind: "issue"; owner: string; repo: string; number: number }
  | { kind: "blob"; owner: string; repo: string; rest: string };

/** What a github.com URL points at, when it is one this module reads better than the page. */
export function githubTarget(raw: string): GithubTarget | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (!/^(www\.)?github\.com$/i.test(u.hostname)) return null;
  const [owner, repo0, what, ...rest] = u.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  if (!owner || !repo0) return null;
  const repo = repo0.replace(/\.git$/, "");
  if (/^(orgs|settings|marketplace|topics|collections|sponsors|apps|features|login|search|explore|notifications)$/i.test(owner)) return null;
  if (!what) return { kind: "repo", owner, repo };
  if ((what === "issues" || what === "pull") && /^\d+$/.test(rest[0] ?? "")) return { kind: "issue", owner, repo, number: Number(rest[0]) };
  if (what === "tree" && rest.length) return { kind: "repo", owner, repo, ref: rest[0], dir: rest.slice(1).join("/") || undefined };
  if (what === "blob" && rest.length > 1) return { kind: "blob", owner, repo, rest: rest.join("/") };
  return null;
}

/** raw.githubusercontent.com for a /blob/ URL's ref and path. */
export const rawUrl = (t: Extract<GithubTarget, { kind: "blob" }>) =>
  `https://raw.githubusercontent.com/${t.owner}/${t.repo}/${t.rest.split("/").map(encodeURIComponent).join("/")}`;

// Asked each time: an app's installation token lasts an hour (auth-app caches and renews it),
// and a connect or disconnect in Settings shows at once.
async function auth(): Promise<Record<string, string>> {
  const token = await import("@/github").then((m) => m.githubToken()).catch(() => null);
  return token ? { authorization: `Bearer ${token}` } : {};
}

// The parts of GitHub's REST answers read here.
type GhUser = { login: string } | null;
type GhIssue = { title: string; state: string; user?: GhUser; created_at: string; labels?: Array<{ name?: string }>; body?: string | null; comments: number; pull_request?: unknown };
type GhPull = { merged_at: string | null; draft?: boolean; head?: { label: string }; base?: { label: string }; commits: number; additions: number; deletions: number; changed_files: number };
type GhFile = { filename: string; status: string; additions: number; deletions: number };
type GhComment = { user?: GhUser; created_at: string; body?: string | null };
type GhRepo = { default_branch: string; full_name: string; owner: { login: string }; name: string; description: string | null; stargazers_count: number; language: string | null; license: { spdx_id: string | null } | null; pushed_at: string; archived: boolean; size: number; private: boolean };
type GhTree = { tree: Array<{ path: string; type: string; size: number; sha: string; mode: string }>; truncated?: boolean };
type GhBlob = { content?: unknown };

async function api(path: string): Promise<unknown> {
  const authed = await auth();
  const token = !!authed.authorization;
  const res = await netFetch(`${API}${path}`, {
    headers: { accept: "application/vnd.github+json", ...authed },
    credentials: "omit", signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) {
    const left = res.headers.get("x-ratelimit-remaining");
    if ((res.status === 403 || res.status === 429) && left === "0") throw new Error(`GitHub's rate limit is used up${token ? "" : " (60 an hour without an account: connect GitHub in Settings for 5,000)"}.`);
    if (res.status === 404) throw new Error(`GitHub has no ${path.split("?")[0].replace(/^\/repos\//, "")}${token ? "" : " (or it is private: connect GitHub in Settings)"}.`);
    throw new Error(`GitHub answered ${res.status} for ${path}`);
  }
  return res.json() as Promise<unknown>;
}

// --- Issues and pull requests --------------------------------------------------------------

const when = (iso: string) => iso?.slice(0, 10) ?? "";

/** An issue or a PR as one markdown document: the opening post, then the thread; a PR adds its branches and files. */
export async function issueMarkdown(t: Extract<GithubTarget, { kind: "issue" }>): Promise<{ title: string; text: string }> {
  const base = `/repos/${t.owner}/${t.repo}`;
  const issue = await api(`${base}/issues/${t.number}`) as GhIssue;
  const pr = issue.pull_request ? await api(`${base}/pulls/${t.number}`) as GhPull : null;
  const [comments, files] = await Promise.all([
    issue.comments ? api(`${base}/issues/${t.number}/comments?per_page=100`) as Promise<GhComment[]> : Promise.resolve([]),
    pr ? api(`${base}/pulls/${t.number}/files?per_page=100`) as Promise<GhFile[]> : Promise.resolve([]),
  ]);
  const state = pr ? (pr.merged_at ? `merged ${when(pr.merged_at)}` : pr.draft ? "draft" : issue.state) : issue.state;
  const out = [
    `# ${issue.title} (${t.owner}/${t.repo}#${t.number})`,
    `${pr ? "Pull request" : "Issue"} · ${state} · opened by @${issue.user?.login} on ${when(issue.created_at)}${issue.labels?.length ? ` · labels: ${issue.labels.map((l) => l.name).join(", ")}` : ""}`,
  ];
  if (pr) out.push(`${pr.head?.label} → ${pr.base?.label} · ${pr.commits} commits, +${pr.additions} −${pr.deletions} in ${pr.changed_files} files`);
  out.push("", issue.body?.trim() || "(no description)");
  if (files.length) {
    out.push("", "## Files changed", ...files.map((f) => `- ${f.filename} (${f.status}, +${f.additions} −${f.deletions})`));
    if (pr && pr.changed_files > files.length) out.push(`- …and ${pr.changed_files - files.length} more`);
  }
  if (comments.length) {
    out.push("", `## Comments (${comments.length}${issue.comments > comments.length ? ` of ${issue.comments}` : ""})`);
    for (const c of comments) out.push("", `**@${c.user?.login}** on ${when(c.created_at)}:`, "", c.body?.trim() ?? "");
  }
  return { title: issue.title, text: out.join("\n") };
}

// --- Repositories ----------------------------------------------------------------------------

/** Repos copied this session: owner/repo@ref → where. A second fetch reuses the copy. */
const copies = new Map<string, string>();

export type RepoResult = { title: string; text: string };

/**
 * Copies a repo into Linux (~/repos/<owner>/<repo>, or <repo>@<ref> for another branch or tag)
 * and describes it: where it is, what's at the top, the README. A very big repo is described
 * from the API instead, unless `force`.
 */
export async function copyRepo(t: Extract<GithubTarget, { kind: "repo" }>, force = false): Promise<RepoResult> {
  const info = await api(`/repos/${t.owner}/${t.repo}`) as GhRepo;
  const ref: string = t.ref ?? info.default_branch;
  const name = String(info.full_name);
  const dir = `${REPOS_DIR}/${info.owner.login}/${info.name}${t.ref && t.ref !== info.default_branch ? `@${t.ref.replace(/[^\w.-]+/g, "-")}` : ""}`;
  const head = [
    `# ${name}${info.description ? `: ${info.description}` : ""}`,
    `★ ${info.stargazers_count} · ${info.language ?? "no main language"} · ${info.license?.spdx_id ?? "no license"} · updated ${when(info.pushed_at)}${info.archived ? " · archived" : ""}`,
  ];

  if (info.size > BIG_REPO_KB && !force) {
    const [tree, readme] = await Promise.all([api(`/repos/${name}/git/trees/${encodeURIComponent(ref)}`) as Promise<GhTree>, readmeOf(name, ref)]);
    return {
      title: name,
      text: [...head, "", `Not copied: the repo is about ${Math.round(info.size / 1024)} MB. Call web_fetch again with force_clone to copy it anyway, or web_fetch single files (github.com/${name}/blob/${ref}/<path>).`, "", "## Top level", ...tree.tree.map((e) => `- ${e.path}${e.type === "tree" ? "/" : ""}`), ...(readme ? ["", "## README", "", readme] : [])].join("\n"),
    };
  }

  const key = `${name}@${ref}`;
  let how = "already copied this session";
  if (!copies.has(key) || force) {
    how = await copyInto(name, ref, dir, info.private);
    copies.set(key, dir);
  }
  const { guestExec } = await import("@/linux");
  const listing = await guestExec("sh", ["-c", 'cd "$1" && ls -1Ap | head -60 && echo "--" && find . -type f -not -path "./.git/*" | wc -l', "sh", dir]);
  const [top, count] = new TextDecoder().decode(listing.stdout).split("--\n");
  const readme = await readmeOf(name, ref);
  const where = t.dir ? `${dir}/${t.dir}` : dir;
  return {
    title: name,
    text: [
      ...head, "",
      `Copied into Linux at ${where} (${count?.trim() ?? "?"} files, ${ref}; ${how}). Read it with your file tools or run: ls, grep -rn, cat. It is outside the app, so nothing here changes the app or its build.`,
      "", "## Top level", ...(top ?? "").trim().split("\n").map((l) => `- ${l}`),
      ...(readme ? ["", "## README", "", readme] : []),
    ].join("\n"),
  };
}

async function readmeOf(name: string, ref: string): Promise<string | null> {
  try {
    const r = await api(`/repos/${name}/readme?ref=${encodeURIComponent(ref)}`) as GhBlob;
    const text = new TextDecoder().decode(Uint8Array.from(atob(String(r.content).replace(/\s/g, "")), (c) => c.charCodeAt(0)));
    return text.length > 6000 ? `${text.slice(0, 6000)}\n…(cut; the whole README is in the copy)` : text;
  } catch {
    return null;
  }
}

/** The archive in one go (through Relay or the extension: codeload allows only GitHub's own site), else file by file. */
async function copyInto(name: string, ref: string, dir: string, isPrivate: boolean): Promise<string> {
  const { guestExec } = await import("@/linux");
  const unpack = async (bytes: Uint8Array, gz: boolean) => {
    const r = await guestExec("sh", ["-c", `rm -rf "$1" && mkdir -p "$1" && tar x${gz ? "z" : ""}f - -C "$1"${gz ? " --strip-components=1" : ""}`, "sh", dir], { input: bytes, timeoutMs: 300_000 });
    if (r.exitCode !== 0) throw new Error(`could not unpack into ${dir}: ${new TextDecoder().decode(r.stderr).slice(0, 300)}`);
  };
  try {
    const res = await netFetch(`${API}/repos/${name}/tarball/${encodeURIComponent(ref)}`, { headers: await auth(), credentials: "omit", signal: AbortSignal.timeout(180_000) });
    if (res.ok) {
      await unpack(new Uint8Array(await res.arrayBuffer()), true);
      return "the whole repo";
    }
  } catch { /* blocked in the tab with no Relay: file by file below */ }

  const tree = await api(`/repos/${name}/git/trees/${encodeURIComponent(ref)}?recursive=1`) as GhTree;
  const blobs: { path: string; size: number; sha: string; mode: string }[] = tree.tree.filter((e) => e.type === "blob");
  const skipped: string[] = [];
  const take: typeof blobs = [];
  let bytes = 0;
  for (const b of blobs) {
    if (SKIP.test(b.path) || b.size > FILE_MAX || b.mode === "120000") { skipped.push(b.path); continue; }
    if (take.length >= TREE_FILES || bytes + b.size > TREE_BYTES) { skipped.push(b.path); continue; }
    take.push(b);
    bytes += b.size;
  }
  const files: { path: string; data: Uint8Array; exec: boolean }[] = [];
  const headers = await auth();
  let next = 0;
  // A few at a time: raw.githubusercontent.com for public repos (no rate limit), the blob API for private ones.
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let i = next++; i < take.length; i = next++) {
      const b = take[i];
      try {
        if (isPrivate) {
          const j = await api(`/repos/${name}/git/blobs/${b.sha}`) as GhBlob;
          files.push({ path: b.path, data: await fromBase64(String(j.content)), exec: b.mode === "100755" });
        } else {
          const res = await netFetch(`https://raw.githubusercontent.com/${name}/${ref.split("/").map(encodeURIComponent).join("/")}/${b.path.split("/").map(encodeURIComponent).join("/")}`, { headers, credentials: "omit", signal: AbortSignal.timeout(TIMEOUT_MS) });
          if (!res.ok) throw new Error(String(res.status));
          files.push({ path: b.path, data: new Uint8Array(await res.arrayBuffer()), exec: b.mode === "100755" });
        }
      } catch {
        skipped.push(b.path);
      }
    }
  }));
  const count = files.length;
  await unpack(await tar(files), false);
  const note = tree.truncated ? " GitHub listed only part of this very large tree." : "";
  return `file by file: ${count} files${skipped.length ? `, ${skipped.length} left out (images, media, archives, build output, files over ${FILE_MAX / 2 ** 20} MB${count >= TREE_FILES ? `, past ${TREE_FILES} files` : ""})` : ""}.${note} With Noveo Relay paired, the whole repo comes in one download`;
}
