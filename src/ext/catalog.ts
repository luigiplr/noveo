// The extension catalog: npm is the index. Search is the registry's own search for the
// noveo-extension keyword (registry.npmjs.org answers browsers with CORS), with the curated
// ./featured.json listed first. A version's metadata, its manifest and its tarball's
// `dist.integrity` come from the registry too. No account and no server of ours.
//
// Bundles are checked, not trusted: the tarball must hash to npm's dist.integrity (Web Crypto,
// ./integrity), and the files Noveo runs come out of that verified tarball. jsDelivr serves
// only what is shown (icons, README images), as a file there can't be checked against the
// tarball's hash.
//
// No browser-only APIs: fetch and Web Crypto exist in the tab, in the Worker and in Node, so
// the public extension pages use this at build time and on request too. Callers in the tab
// pass netFetch (src/net.ts).
import featured from "./featured.json" with { type: "json" };
import { isCompatible, KEYWORD, NOVEO_API_VERSION, parseManifest, type ManifestResult } from "./manifest";
import { IntegrityError, verifyIntegrity } from "./integrity";

export const REGISTRY = "https://registry.npmjs.org";
export const CDN = "https://cdn.jsdelivr.net/npm";

type Fetch = typeof fetch;
export type CatalogOptions = { fetch?: Fetch; signal?: AbortSignal };

/** An npm package name (scoped or not), checked before it goes into a URL. */
const NAME = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
export const isPackageName = (name: string) => name.length <= 214 && NAME.test(name);

function checkName(name: string) {
  if (!isPackageName(name)) throw new Error(`${JSON.stringify(name)} isn't an npm package name.`);
}
function checkVersion(version: string) {
  if (!VERSION.test(version)) throw new Error(`${JSON.stringify(version)} isn't an exact version.`);
}

export type FeaturedExtension = { name: string; version: string; category?: string; blurb?: string };
export type FeaturedTemplate = { slug: string; package: string; version: string; template: string };
export const FEATURED = featured as { extensions: FeaturedExtension[]; templates: FeaturedTemplate[] };

/** One search result, as the marketplace and the public directory list it. */
export type CatalogEntry = {
  name: string;
  version: string;
  description: string;
  keywords: string[];
  /** When this version was published (ISO). */
  date?: string;
  links: { npm: string; homepage?: string; repository?: string };
  publisher?: string;
  featured: boolean;
};

type SearchObject = {
  package: {
    name: string;
    version: string;
    description?: string;
    keywords?: string[];
    date?: string;
    links?: { npm?: string; homepage?: string; repository?: string };
    publisher?: { username?: string };
  };
};

async function getJson<T>(url: string, opts: CatalogOptions, init?: RequestInit): Promise<T> {
  const res = await (opts.fetch ?? fetch)(url, { ...init, signal: opts.signal });
  if (res.status === 404) throw new Error("npm has no such package or version.");
  if (!res.ok) throw new Error(`npm answered ${res.status}.`);
  return (await res.json()) as T;
}

const npmPage = (name: string) => `https://www.npmjs.com/package/${name}`;

/**
 * Extensions matching `text` (empty: all of them), featured ones first. npm's search caps a
 * page at 250; `from` pages on.
 */
export async function searchCatalog(query: { text?: string; size?: number; from?: number } = {}, opts: CatalogOptions = {}): Promise<{ entries: CatalogEntry[]; total: number }> {
  const text = `keywords:${KEYWORD}${query.text?.trim() ? ` ${query.text.trim().slice(0, 100)}` : ""}`;
  const size = Math.min(Math.max(query.size ?? 50, 1), 250);
  const url = `${REGISTRY}/-/v1/search?text=${encodeURIComponent(text)}&size=${size}&from=${Math.max(query.from ?? 0, 0)}`;
  const r = await getJson<{ objects: SearchObject[]; total: number }>(url, opts);
  const pinned = new Set(FEATURED.extensions.map((f) => f.name));
  const entries = r.objects
    .filter((o) => isPackageName(o.package.name) && o.package.keywords?.includes(KEYWORD))
    .map(({ package: p }): CatalogEntry => ({
      name: p.name,
      version: p.version,
      description: p.description ?? "",
      keywords: p.keywords ?? [],
      date: p.date,
      links: { npm: p.links?.npm ?? npmPage(p.name), homepage: p.links?.homepage, repository: p.links?.repository },
      publisher: p.publisher?.username,
      featured: pinned.has(p.name),
    }));
  entries.sort((a, b) => Number(b.featured) - Number(a.featured));
  return { entries, total: r.total };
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
  const pkg = await getJson<Record<string, any>>(`${REGISTRY}/${name}/${version}`, opts);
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
