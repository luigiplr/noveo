// Pull requests for a project saved to GitHub (src/githubPullRequest.ts opens them): the title and
// body, which sign-ins may open one, and reusing an open one for the branch. Pure, with no
// imports, for `node --test` (scripts/github-pull.test.mjs).

/** The push dialog's default "What changed", which says nothing a title should repeat. */
export const DEFAULT_MESSAGE = "Update from Noveo";

const cut = (t: string, n: number) => (t.length <= n ? t : t.slice(0, n - 1).replace(/\s+\S*$/, "") + "…");

/**
 * The title and body. `subjects` are the project's commits, newest first (one per agent turn,
 * its closing summary: src/gitHistory.ts turnMessage). A "What changed" the visitor typed wins
 * the title; otherwise the last turn's summary does.
 */
export function prText(opts: { project: string; message?: string; subjects: string[]; max?: number }): { title: string; body: string } {
  const max = opts.max ?? 10;
  const seen = new Set<string>();
  const own = opts.subjects
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s && s !== "Start" && s !== "Changes" && !seen.has(s) && !!seen.add(s));
  const typed = opts.message?.trim() && opts.message.trim() !== DEFAULT_MESSAGE ? opts.message.trim() : "";
  const title = cut(typed || own[0] || `Update ${opts.project}`, 72);
  const shown = own.slice(0, max).reverse(); // oldest first, as they happened
  const earlier = own.length - shown.length;
  const lines = [
    ...(shown.length ? ["Recent changes:", "", ...(earlier ? [`- …and ${earlier} earlier`] : []), ...shown.map((s) => `- ${s}`), ""] : []),
    "Made with [Noveo](https://noveo.dev).",
  ];
  return { title, body: lines.join("\n") };
}

/** What the saved sign-in can do, as far as this tab can tell before asking GitHub. */
export type Grant =
  /** The visitor's GitHub App: its installation's permissions. */
  | { kind: "app"; permissions?: Record<string, string | undefined> }
  /**
   * A token. `scopes` is GitHub's X-OAuth-Scopes, which classic and OAuth tokens (gh's or Noveo's
   * sign-in) carry. A fine-grained one (github_pat_) has permissions instead, which only a call shows.
   */
  | { kind: "token"; scopes?: string; fineGrained?: boolean };

/** Why this sign-in can't open a pull request, or null when it can (or might: a fine-grained token says only when tried). */
export function prBlocker(g: Grant): string | null {
  if (g.kind === "app") return g.permissions?.pull_requests === "write" ? null : "Your GitHub app can't open pull requests yet.";
  if (g.fineGrained || g.scopes === undefined) return null;
  const scopes = g.scopes.split(",").map((s) => s.trim());
  return scopes.includes("repo") || scopes.includes("public_repo") ? null : "This token can't open pull requests.";
}

/** A failed pulls call in a short line, or null when it isn't one this falls back from. */
export function prRefusal(status: number | undefined, message = ""): string | null {
  if (status === 401 || status === 403 || status === 404) return "GitHub didn't let this sign-in open a pull request.";
  if (status === 422 && /no commits between/i.test(message)) return "The branch has nothing new to merge yet.";
  return null;
}

export type Pull = { number: number; html_url: string };
/** The two calls this needs, so the choice between them is testable without GitHub. */
export type PullsApi = {
  /** Open pull requests from `head` (owner:branch) into `base`. */
  list(head: string, base: string): Promise<Pull[]>;
  create(p: { head: string; base: string; title: string; body: string }): Promise<Pull>;
};

/** The open pull request for the branch if there is one, else a new one. */
export async function openOrReuse(api: PullsApi, p: { owner: string; branch: string; base: string; title: string; body: string }): Promise<Pull & { reused: boolean }> {
  const head = `${p.owner}:${p.branch}`;
  const open = (await api.list(head, p.base))[0];
  if (open) return { ...open, reused: true };
  return { ...(await api.create({ head: p.branch, base: p.base, title: p.title, body: p.body })), reused: false };
}

/** GitHub's page to open one by hand: today's fallback. */
export const compareUrl = (owner: string, name: string, base: string, branch: string) =>
  `https://github.com/${owner}/${name}/compare/${encodeURIComponent(base)}...${encodeURIComponent(branch)}?expand=1`;
