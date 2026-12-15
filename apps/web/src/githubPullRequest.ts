// "Open pull request" after a save to GitHub, and the agent's open_pull_request: one from the
// project's branch into the repository's default branch, or the open one already there. A
// sign-in that can't open one gets GitHub's compare page and a short reason instead.
import { githubGrant, pullsApi, statusOf } from "@/github";
import { compareUrl, openOrReuse, prBlocker, prRefusal, prText } from "@/githubPull";

export type PullResult =
  | { kind: "opened" | "reused"; url: string; number: number }
  | { kind: "blocked"; why: string; compare: string };

/** Before the button shows: why this sign-in can't open one, or null when it can (or might). */
export async function pullRequestBlocker(): Promise<string | null> {
  const g = await githubGrant().catch(() => null);
  return g ? prBlocker(g) : "Connect GitHub to open pull requests.";
}

/** The project's recent commit subjects, newest first; none when it has no history. */
async function subjects(): Promise<string[]> {
  const { commits } = await import("@/ui/history");
  return (await commits(30).catch(() => [])).map((c) => c.subject);
}

export async function openPullRequest(opts: { owner: string; name: string; branch: string; base: string; project: string; message?: string }): Promise<PullResult> {
  const { owner, name, branch, base } = opts;
  const compare = compareUrl(owner, name, base, branch);
  if (branch === base) return { kind: "blocked", why: `This project is saved on ${base} itself.`, compare };
  const blocked = await pullRequestBlocker();
  if (blocked) return { kind: "blocked", why: blocked, compare };
  const { title, body } = prText({ project: opts.project, ...(opts.message !== undefined ? { message: opts.message } : {}), subjects: await subjects() });
  try {
    const pr = await openOrReuse(await pullsApi(owner, name), { owner, branch, base, title, body });
    return { kind: pr.reused ? "reused" : "opened", url: pr.html_url, number: pr.number };
  } catch (e) {
    const why = prRefusal(statusOf(e), (e as Error)?.message);
    if (why) return { kind: "blocked", why, compare };
    throw e;
  }
}
