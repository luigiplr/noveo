// Build from GitHub: a site whose host builds from a repository. Publishing commits the app's
// files to the site's branch (src/github.ts pushFiles: one commit, never the default branch,
// refused when someone else pushed since), then asks the host to build that commit. Vercel only,
// through its GitHub app on the repository; each publish is a commit people can review.
import { forHost } from "./source";
import { projectPrefs, type Credentials } from "./store";
import { DeployError, type DeployContext, type DeployOutcome, type Site } from "./types";

export async function deployFromGithub(ctx: DeployContext, cred: unknown, site: Site): Promise<DeployOutcome> {
  const gh = site.github;
  if (!gh) throw new DeployError("This site doesn't build from GitHub.");
  if (site.provider !== "vercel") throw new DeployError("Build from GitHub works with Vercel sites.");
  const [github, { freshVercelCredential }, { deployVercelGit }] = await Promise.all([import("@/github"), import("./vercelSignIn"), import("./vercel")]);
  if (!(await github.githubToken())) throw new DeployError("Connect GitHub first.", "Settings › GitHub.");
  const files = forHost(await ctx.guest.source(ctx), ctx.log, "", ctx.kind);
  ctx.log(`Committing to ${gh.owner}/${gh.name} on ${gh.branch}`, "step");
  ctx.progress("Pushing to GitHub", null);
  let pushed: { sha: string };
  try {
    pushed = await github.pushFiles({ owner: gh.owner, name: gh.name, branch: gh.branch, files: new Map(files.map((f) => [f.path, f.bytes])), message: `Publish ${site.name} (${site.env}) from Noveo`, base: gh.sha, log: (l) => ctx.log(l) });
  } catch (e) {
    if (e instanceof github.BehindError) throw new DeployError(`${gh.branch} has commits Noveo didn't make.`, "Pull them into the project, or pick another branch in Project settings › Sites.");
    throw new DeployError(`Couldn't push to GitHub: ${(e as Error).message}`);
  }
  await projectPrefs.patchSite(ctx.projectId, site.id, (s) => ({ ...s, github: { ...gh, sha: pushed.sha } }));
  return deployVercelGit(ctx, await freshVercelCredential(cred as Credentials["vercel"]), { owner: gh.owner, repo: gh.name, ref: gh.branch, sha: pushed.sha });
}
