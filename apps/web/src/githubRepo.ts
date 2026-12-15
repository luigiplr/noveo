// GitHub repository names and the gh.noveo.dev shortcut, kept free of Octokit and browser
// globals so both the Worker and the app's first deep-link module can use them.
export type RepoName = { owner: string; name: string };
export type RepoPath = RepoName & { branch?: string };

const OWNER = /^[A-Za-z0-9-]+$/;
const REPO = /^[A-Za-z0-9._-]+$/;

function valid(owner: string | undefined, name: string | undefined): RepoName | null {
  if (!owner || !name || !OWNER.test(owner) || !REPO.test(name)) return null;
  const clean = name.replace(/\.git$/, "");
  return clean && clean !== "." && clean !== ".." ? { owner, name: clean } : null;
}

/** owner/name from a pasted URL, `git@github.com:o/n.git` or `o/n`; null when it isn't one. */
export function parseRepo(input: string): RepoName | null {
  const s = input.trim().replace(/\.git$/, "").replace(/\/+$/, "");
  const m = s.match(/^(?:https?:\/\/(?:www\.)?github\.com\/|git@github\.com:|github\.com\/)?([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)(?:\/.*)?$/);
  return valid(m?.[1], m?.[2]);
}

/**
 * /owner/repo, or /owner/repo/tree/a/branch. Other GitHub pages (blobs, issues, actions) don't
 * name a project to import. Each segment is decoded separately, so an encoded slash can't
 * turn a repository name into a different path.
 */
export function parseRepoPath(pathname: string): RepoPath | null {
  let parts: string[];
  try {
    parts = pathname.split("/").slice(1).map(decodeURIComponent);
    if (parts.at(-1) === "") parts.pop();
  } catch {
    return null;
  }
  const repo = valid(parts[0], parts[1]);
  if (!repo) return null;
  if (parts.length === 2) return repo;
  if (parts[2] !== "tree" || parts.length < 4) return null;
  const branch = parts.slice(3).join("/");
  // Octokit takes the ref as data, but bounds and controls still make a bad deep link a 404.
  if (!branch || branch.length > 1000 || /[\u0000-\u001f\u007f]/.test(branch) || branch.includes("..")) return null;
  return { ...repo, branch };
}
