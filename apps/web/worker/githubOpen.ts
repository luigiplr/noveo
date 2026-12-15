// gh.noveo.dev/owner/repo is a short, public address for the factory's existing GitHub
// importer. The Worker only redirects; repository files still go straight from GitHub to
// the visitor's tab, and a private repository uses that tab's own saved GitHub connection.
import { parseRepoPath } from "../src/githubRepo";

/** The /app deep link for a gh. request, or null when this isn't one. */
export function githubAppUrl(url: URL, primaryHost?: string): URL | null {
  const host = url.hostname;
  const production = !!primaryHost && host === `gh.${primaryHost}`;
  const local = host === "gh.localhost" || host === "gh.noveo.localhost";
  if (!production && !local) return null;
  const repo = parseRepoPath(url.pathname);
  if (!repo) return null;

  // Production always lands on the one canonical, secure app origin. Local development keeps
  // its scheme and port (http://localhost:5173 and https://noveo.localhost both work).
  const target = production ? new URL(`https://${primaryHost}/app`) : new URL("/app", url);
  if (local) target.hostname = host.slice(3);
  target.searchParams.set("github", `${repo.owner}/${repo.name}`);
  if (repo.branch) target.searchParams.set("branch", repo.branch);
  // A repository link is already a choice of what to open; don't cover its import with the tour.
  target.searchParams.set("intro", "0");
  return target;
}
