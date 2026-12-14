// Fetching one package, pinned and checked. Listing and searching are the hub index's
// (./hubIndex.ts); this is what installing needs:
//   npm: an exact version's metadata and manifest from the registry, the newest version this
//        Noveo runs, and the tarball, which must hash to npm's dist.integrity (Web Crypto,
//        ./integrity) before fflate and modern-tar unpack it. A single file on jsDelivr can't be
//        checked against the tarball's hash, so npm files come from the tarball and jsDelivr
//        serves only what is shown (images, the README).
//   git: a repo's tree at the pinned commit from GitHub's API, and each file from jsDelivr's
//        GitHub mirror at that commit, checked against the tree's git blob hash (SHA-1 over
//        "blob <size>\0" + bytes), so nothing is trusted that the commit doesn't name.
// The registry, GitHub's API and jsDelivr all answer browsers (CORS). No account and no server
// of ours. No browser-only APIs: the indexer (worker/hub/) uses this too. Callers in the tab
// pass netFetch (src/net.ts).
import featured from "./featured.json" with { type: "json" };
import { isCompatible, NOVEO_API_VERSION, parseManifest, type ManifestResult } from "./manifest";
import { IntegrityError, verifyIntegrity } from "./integrity";

export const REGISTRY = "https://registry.npmjs.org";
export const CDN = "https://cdn.jsdelivr.net/npm";
export const CDN_GH = "https://cdn.jsdelivr.net/gh";
export const GITHUB_API = "https://api.github.com";

/** The reviewed subset: pinned sources someone at Noveo has read (./featured.json). */
export const REVIEWED: readonly string[] = (featured as { reviewed: string[] }).reviewed;

type Fetch = typeof fetch;
export type CatalogOptions = { fetch?: Fetch; signal?: AbortSignal };

/** An npm package name (scoped or not), checked before it goes into a URL. */
const NAME = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
export const isPackageName = (name: string) => name.length <= 214 && NAME.test(name);

async function getJson<T>(url: string, opts: CatalogOptions, init?: RequestInit): Promise<T> {
  const res = await (opts.fetch ?? fetch)(url, { ...init, signal: opts.signal });
  const who = url.startsWith(GITHUB_API) ? "GitHub" : "npm";
  if (res.status === 404) throw new Error(`${who} has no such package, version or commit.`);
  if (!res.ok) throw new Error(`${who} answered ${res.status}.`);
  return (await res.json()) as T;
}

function checkName(name: string) {
  if (!isPackageName(name)) throw new Error(`${JSON.stringify(name)} isn't an npm package name.`);
}
function checkVersion(version: string) {
  if (!VERSION.test(version)) throw new Error(`${JSON.stringify(version)} isn't an exact version.`);
}


/** One version of a package, as npm publishes it, with its manifest checked. */
export type VersionInfo = {
  name: string;
  version: string;
  /** npm's SRI string for the tarball ("sha512-…"). */
  integrity: string;
  tarball: string;
  manifest: ManifestResult;
  /** Whether this Noveo runs it (engines.noveo). */
  compatible: boolean;
  deprecated?: string;
  /** The raw package.json fields the pages show. */
  pkg: Record<string, unknown>;
};

/** An exact version's metadata and manifest (registry.npmjs.org/<name>/<version>). */
export async function versionInfo(name: string, version: string, opts: CatalogOptions = {}): Promise<VersionInfo> {
  checkName(name);
  checkVersion(version);
  const pkg = await getJson<Record<string, unknown>>(`${REGISTRY}/${name}/${version}`, opts);
  const dist = (pkg.dist ?? {}) as { integrity?: string; tarball?: string };
  if (!dist.integrity || !dist.tarball) throw new Error(`npm lists no integrity for ${name}@${version}.`);
  if (pkg.name !== name || pkg.version !== version) throw new Error(`npm answered with another package for ${name}@${version}.`);
  const manifest = parseManifest(pkg);
  return {
    name,
    version,
    integrity: dist.integrity,
    tarball: dist.tarball,
    manifest,
    compatible: manifest.ok && isCompatible(manifest.manifest),
    deprecated: typeof pkg.deprecated === "string" ? pkg.deprecated : undefined,
    pkg,
  };
}

/**
 * The newest version this Noveo can run: not deprecated, not a prerelease (unless it's the
 * only kind there is), and with engines.noveo admitting NOVEO_API_VERSION. Reads npm's
 * abbreviated packument, then that version's full metadata.
 */
export async function latestCompatible(name: string, opts: CatalogOptions & { api?: string } = {}): Promise<VersionInfo | null> {
  checkName(name);
  const doc = await getJson<{ "dist-tags"?: Record<string, string>; versions: Record<string, { engines?: { noveo?: string }; deprecated?: string }> }>(
    `${REGISTRY}/${name}`, opts, { headers: { accept: "application/vnd.npm.install-v1+json" } },
  );
  const { default: rcompare } = await import("semver/functions/rcompare.js");
  const ok = Object.entries(doc.versions)
    .filter(([v, m]) => VERSION.test(v) && !m.deprecated && typeof m.engines?.noveo === "string" && isCompatible({ engines: { noveo: m.engines.noveo } }, opts.api ?? NOVEO_API_VERSION))
    .map(([v]) => v)
    .sort(rcompare);
  const pick = ok.find((v) => !v.includes("-")) ?? ok[0];
  return pick ? versionInfo(name, pick, opts) : null;
}

/** A file of a package on jsDelivr, for display only (never run). */
export function cdnUrl(name: string, version: string, path: string): string {
  checkName(name);
  checkVersion(version);
  const clean = path.replace(/^\.?\//, "");
  if (clean.split("/").includes("..")) throw new Error("That path leaves the package.");
  return `${CDN}/${name}@${version}/${clean.split("/").map(encodeURIComponent).join("/")}`;
}

/** The most a tarball may weigh, packed and unpacked. */
export const MAX_TARBALL = 10 * 2 ** 20;
export const MAX_UNPACKED = 40 * 2 ** 20;

/**
 * The package's files from its tarball, checked against npm's integrity first. Paths are
 * relative to the package root ("dist/server.js"). Only regular files are kept.
 */
export async function fetchPackage(info: Pick<VersionInfo, "name" | "version" | "integrity" | "tarball">, opts: CatalogOptions = {}): Promise<Map<string, Uint8Array>> {
  const url = new URL(info.tarball);
  // npm's tarballs live on its registry; anything else in the metadata is refused.
  if (url.origin !== REGISTRY) throw new Error(`${info.name}'s tarball isn't on npm's registry.`);
  const res = await (opts.fetch ?? fetch)(url.href, { signal: opts.signal });
  if (!res.ok) throw new Error(`npm answered ${res.status} for ${info.name}@${info.version}.`);
  const size = Number(res.headers.get("content-length") ?? 0);
  if (size > MAX_TARBALL) throw new Error(`${info.name} is larger than ${MAX_TARBALL / 2 ** 20} MB.`);
  const tgz = new Uint8Array(await res.arrayBuffer());
  if (tgz.length > MAX_TARBALL) throw new Error(`${info.name} is larger than ${MAX_TARBALL / 2 ** 20} MB.`);
  if (!(await verifyIntegrity(tgz, info.integrity))) throw new IntegrityError(`${info.name}@${info.version}`);
  return unpackPackage(tgz);
}

/** A verified .tgz's regular files, without npm's leading "package/" folder. */
export async function unpackPackage(tgz: Uint8Array): Promise<Map<string, Uint8Array>> {
  const [{ gunzipSync }, { unpackTar }] = await Promise.all([import("fflate"), import("modern-tar")]);
  const tar = gunzipSync(tgz);
  if (tar.length > MAX_UNPACKED) throw new Error(`It unpacks to more than ${MAX_UNPACKED / 2 ** 20} MB.`);
  const files = new Map<string, Uint8Array>();
  for (const entry of await unpackTar(tar)) {
    if (entry.header.type !== "file" || !entry.data) continue;
    const path = entry.header.name.replace(/^[^/]+\//, "");
    if (!path || path.split("/").some((s) => s === ".." || s === "") || path.startsWith("/")) continue;
    files.set(path, entry.data);
  }
  return files;
}

// --- git (GitHub) --------------------------------------------------------------------------

export type GitRef = { owner: string; repo: string; ref: string; subdir?: string };
type TreeEntry = { path: string; type: string; sha: string; size?: number };

/** The default branch's head commit, to pin an unpinned git spec. */
export async function gitHead(owner: string, repo: string, opts: CatalogOptions = {}): Promise<{ sha: string; date: string; archived: boolean; fork: boolean }> {
  const r = await getJson<{ default_branch: string; archived: boolean; fork: boolean }>(`${GITHUB_API}/repos/${owner}/${repo}`, opts);
  const c = await getJson<{ sha: string; commit: { committer?: { date?: string } } }>(`${GITHUB_API}/repos/${owner}/${repo}/commits/${encodeURIComponent(r.default_branch)}`, opts);
  return { sha: c.sha, date: c.commit.committer?.date ?? "", archived: r.archived, fork: r.fork };
}

/** The package's files at the pinned commit (paths relative to its subdir), with their blob hashes. */
export async function gitFiles(g: GitRef, opts: CatalogOptions = {}): Promise<Map<string, TreeEntry>> {
  const t = await getJson<{ tree: TreeEntry[]; truncated: boolean }>(`${GITHUB_API}/repos/${g.owner}/${g.repo}/git/trees/${g.ref}?recursive=1`, opts);
  if (t.truncated) throw new Error(`${g.owner}/${g.repo} is too large to read.`);
  const prefix = g.subdir ? `${g.subdir}/` : "";
  const out = new Map<string, TreeEntry>();
  for (const e of t.tree) if (e.type === "blob" && e.path.startsWith(prefix)) out.set(e.path.slice(prefix.length), e);
  return out;
}

/** git's blob hash: SHA-1 over "blob <size>\0" and the bytes. */
export async function gitBlobSha(bytes: Uint8Array): Promise<string> {
  const head = new TextEncoder().encode(`blob ${bytes.length}\0`);
  const all = new Uint8Array(head.length + bytes.length);
  all.set(head);
  all.set(bytes, head.length);
  const sum = new Uint8Array(await crypto.subtle.digest("SHA-1", all));
  return [...sum].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Reads `paths` of a pinned git package from jsDelivr, each checked against the commit's tree. */
export async function fetchGitPackage(g: GitRef, paths: string[], tree?: Map<string, TreeEntry>, opts: CatalogOptions = {}): Promise<Map<string, Uint8Array>> {
  if (!/^[0-9a-f]{40}$/.test(g.ref)) throw new Error("A git source must be pinned to a commit.");
  const files = tree ?? (await gitFiles(g, opts));
  const out = new Map<string, Uint8Array>();
  let total = 0;
  for (const path of paths) {
    const entry = files.get(path);
    if (!entry) throw new Error(`${path} isn't in ${g.owner}/${g.repo} at that commit.`);
    if ((total += entry.size ?? 0) > MAX_UNPACKED) throw new Error(`It's more than ${MAX_UNPACKED / 2 ** 20} MB.`);
    const full = (g.subdir ? `${g.subdir}/` : "") + path;
    const res = await (opts.fetch ?? fetch)(`${CDN_GH}/${g.owner}/${g.repo}@${g.ref}/${full.split("/").map(encodeURIComponent).join("/")}`, { signal: opts.signal });
    if (!res.ok) throw new Error(`jsDelivr answered ${res.status} for ${path}.`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if ((await gitBlobSha(bytes)) !== entry.sha) throw new IntegrityError(`${path} of ${g.owner}/${g.repo}`);
    out.set(path, bytes);
  }
  return out;
}
