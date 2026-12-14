// Where a package comes from, as one string, always pinned (an update is an explicit new pin):
//   npm:<name>@<exact version>                          npm:noveo-fly@1.2.0, npm:@acme/kit@0.3.1
//   git:github.com/<owner>/<repo>@<commit sha>[/<subdir>]   one repo may hold several packages
// The install link takes an unpinned spec (npm:<name>, git:github.com/<owner>/<repo>[/<subdir>]);
// the tab pins it to the newest compatible version or the default branch's head before asking.
// Import-free, so the indexer and the public pages use it too.

export type Source =
  | { kind: "npm"; name: string; version?: string }
  | { kind: "git"; host: "github.com"; owner: string; repo: string; ref?: string; subdir?: string };

const NPM_NAME = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const GH_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const GH_REPO = /^[A-Za-z0-9._-]{1,100}$/;
const SHA = /^[0-9a-f]{40}$/;
const SUBDIR = /^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[\w.@+-]+(?:\/[\w.@+-]+)*$/;

/** Parses a spec. `pinned`: also require the exact version or commit. Null when it isn't one. */
export function parseSource(spec: string, opts: { pinned?: boolean } = {}): Source | null {
  const s = spec.trim();
  if (s.startsWith("npm:")) {
    const rest = s.slice(4);
    const at = rest.lastIndexOf("@");
    const [name, version] = at > 0 ? [rest.slice(0, at), rest.slice(at + 1)] : [rest, undefined];
    if (!NPM_NAME.test(name) || name.length > 214) return null;
    if (version !== undefined && !VERSION.test(version)) return null;
    if (opts.pinned && !version) return null;
    return { kind: "npm", name, ...(version ? { version } : {}) };
  }
  if (s.startsWith("git:github.com/")) {
    const m = /^git:github\.com\/([^/@]+)\/([^/@]+)(?:@([^/]+))?(?:\/(.+))?$/.exec(s);
    if (!m) return null;
    const owner = m[1]!, repo = m[2]!, ref = m[3], subdir = m[4];
    if (!GH_NAME.test(owner) || !GH_REPO.test(repo) || repo === "." || repo === "..") return null;
    if (ref !== undefined && !SHA.test(ref)) return null;
    if (subdir !== undefined && !SUBDIR.test(subdir)) return null;
    if (opts.pinned && !ref) return null;
    return { kind: "git", host: "github.com", owner, repo, ...(ref ? { ref } : {}), ...(subdir ? { subdir } : {}) };
  }
  return null;
}

/** The spec string for a source. */
export function formatSource(s: Source): string {
  if (s.kind === "npm") return `npm:${s.name}${s.version ? `@${s.version}` : ""}`;
  return `git:github.com/${s.owner}/${s.repo}${s.ref ? `@${s.ref}` : ""}${s.subdir ? `/${s.subdir}` : ""}`;
}

/** A package's identity whatever its version: the spec without the pin. */
export const packageId = (s: Source) => formatSource(s.kind === "npm" ? { ...s, version: undefined } : { ...s, ref: undefined });

/** The public page's path segments for a package: /packages/npm/@acme/kit, /packages/git/github.com/o/r/sub. */
export const pagePath = (s: Source) => `/packages/${packageId(s).replace(/^npm:/, "npm/").replace(/^git:/, "git/")}`;

/** The install link that opens the package in the app (it asks before installing anything). */
export const installLink = (s: Source, origin = "https://noveo.dev") =>
  `${origin}/app?install=${encodeURIComponent(packageId(s)).replace(/%3A/g, ":").replace(/%40/g, "@").replace(/%2F/g, "/")}`;
