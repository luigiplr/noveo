// open_pull_request: the push dialog's "Open pull request" (src/githubPullRequest.ts), for the agent.
import type { HostTool } from "./types";

export const openPullRequestTool: HostTool = {
  name: "open_pull_request",
  description: "Opens a GitHub pull request from the branch this project was last saved to into the repository's default branch, or returns the one already open for that branch. The title and body come from the project's recent changes. It doesn't save first: if there are changes since the last save, ask the person to save to GitHub.",
  idempotent: false,
  inputSchema: { type: "object", properties: {} },
  async execute() {
    const [{ getState }, { getLink, getRepo }, { openPullRequest }] = await Promise.all([import("@/ui/factory"), import("@/github"), import("@/githubPullRequest")]);
    const s = getState();
    const link = s.projectId ? await getLink(s.projectId) : undefined;
    if (!link) return "This project isn't on GitHub yet. Ask the person to save it there first.";
    const r = await openPullRequest({ ...link, base: (await getRepo(link.owner, link.name)).defaultBranch, project: s.projects.find((p) => p.id === s.projectId)?.name ?? link.name });
    return r.kind === "blocked" ? `${r.why} The person can open one here: ${r.compare}` : `${r.kind === "reused" ? "Already open" : "Opened"}: #${r.number} ${r.url}`;
  },
};
