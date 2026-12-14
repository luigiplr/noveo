// The package hub's indexer: every 30 minutes (a Cron Trigger, infra/hub.tf) it merges npm's
// search for the keyword noveo-package and GitHub's search for the topic noveo-package, checks
// each manifest with the same zod schema the tab uses (src/ext/manifest.ts), records the exact
// version or commit, monthly downloads, publish time and part counts, and writes the index in
// pages (src/ext/hubIndex.ts) to R2, where the tab and the public pages read it.
//
// Self-listing, no review gate: anything that lists itself and has a valid manifest is listed;
// forks, archived repos and invalid manifests are left out. featured.json marks the reviewed
// pins. A repo is read again only when its default branch's head moves, and an npm package only
// when its version does (downloads are refreshed once a day).
//
// Everything it touches is passed in (IndexerDeps), so it runs under `node --test`.
import { REVIEWED, versionInfo, gitBlobSha } from "../../src/ext/catalog";
import { paginate, type IndexEntry } from "../../src/ext/hubIndex";
import { isCompatible, KEYWORD, parseManifest, type Manifest } from "../../src/ext/manifest";
import { countParts, partTypes, resolveParts, type Parts } from "../../src/ext/parts";
import { formatSource, packageId, type Source } from "../../src/ext/source";

export type Store = {
  getJson<T>(key: string): Promise<T | null>;
  putJson(key: string, value: unknown, opts?: { cacheSeconds?: number }): Promise<void>;
};

export type IndexerDeps = {
  fetch: typeof fetch;
  store: Store;
  /** A GitHub token raises the search and API limits (5,000 an hour); without one, 60. */
  githubToken?: string;
  now?: () => Date;
  log?: (line: string) => void;
};

type NpmCache = { version: string; entry: IndexEntry | null; downloadsAt: string };
type GitCache = { head: string; entries: IndexEntry[] };
type State = { npm: Record<string, NpmCache>; git: Record<string, GitCache> };

const DAY = 86_400_000;
const STATE = "state/indexer.json";

function authorOf(m: Manifest): string | undefined {
  return typeof m.author === "string" ? m.author.replace(/\s*[<(].*$/, "").trim() || undefined : m.author?.name;
}
const repoUrl = (m: Manifest) => (typeof m.repository === "string" ? m.repository : m.repository?.url)?.replace(/^git\+/, "").replace(/\.git$/, "");
const slug = (s: string) => s.toLowerCase().replace(/^@[^/]+\//, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

/** One index entry from a checked manifest and its file list. */
export function entryFor(source: Source, m: Manifest, files: string[], extra: { downloads: number; published: string }): IndexEntry {
  const parts: Parts = resolveParts(m, files);
  return {
    id: packageId(source),
    source: formatSource(source),
    name: m.name,
    displayName: m.noveo.displayName,
    description: m.description,
    author: authorOf(m),
    version: m.version,
    license: m.license,
    keywords: m.keywords.slice(0, 20),
    categories: m.noveo.categories,
    parts: countParts(parts),
    types: partTypes(parts),
    templates: parts.templates.map((path) => ({ slug: `${slug(m.name)}-${slug(path.split("/").at(-1)!)}`, path, name: path.split("/").at(-1)!, description: "" })),
    permissions: m.noveo.permissions,
    net: m.noveo.net,
    downloads: extra.downloads,
    published: extra.published,
    image: m.noveo.image,
    video: m.noveo.video,
    homepage: m.homepage,
    repository: repoUrl(m),
    reviewed: REVIEWED.includes(formatSource(source)),
    compatible: isCompatible(m),
  };
}

async function json<T>(deps: IndexerDeps, url: string, headers: Record<string, string> = {}): Promise<T | null> {
  const res = await deps.fetch(url, { headers: { "user-agent": "noveo-hub-indexer", ...headers } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status} for ${url}`);
  return (await res.json()) as T;
}

// --- npm -----------------------------------------------------------------------------------

type NpmHit = { package: { name: string; version: string; date?: string; keywords?: string[] } };

async function npmCandidates(deps: IndexerDeps): Promise<NpmHit["package"][]> {
  const out: NpmHit["package"][] = [];
  for (let from = 0; from < 5000; from += 250) {
    const r = await json<{ objects: NpmHit[]; total: number }>(deps, `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(`keywords:${KEYWORD}`)}&size=250&from=${from}`);
    if (!r) break;
    out.push(...r.objects.map((o) => o.package).filter((p) => p.keywords?.includes(KEYWORD)));
    if (from + 250 >= r.total) break;
  }
  return out;
}

async function npmEntry(deps: IndexerDeps, p: NpmHit["package"], cached: NpmCache | undefined, now: Date): Promise<NpmCache> {
  const fresh = cached && cached.version === p.version;
  let entry = fresh ? cached.entry : null;
  if (!fresh) {
    const info = await versionInfo(p.name, p.version, { fetch: deps.fetch });
    if (!info.manifest.ok) {
      deps.log?.(`npm ${p.name}@${p.version}: ${info.manifest.errors.slice(0, 2).join("; ")}`);
      return { version: p.version, entry: null, downloadsAt: now.toISOString() };
    }
    const listing = await json<{ files: Array<{ name: string }> }>(deps, `https://data.jsdelivr.com/v1/packages/npm/${p.name}@${p.version}?structure=flat`);
    const files = (listing?.files ?? []).map((f) => f.name.replace(/^\//, ""));
    entry = entryFor({ kind: "npm", name: p.name, version: p.version }, info.manifest.manifest, files, { downloads: 0, published: p.date ?? now.toISOString() });
  }
  if (!entry) return { version: p.version, entry: null, downloadsAt: cached?.downloadsAt ?? now.toISOString() };
  const stale = !fresh || now.getTime() - Date.parse(cached!.downloadsAt) > DAY;
  if (stale) {
    const d = await json<{ downloads?: number }>(deps, `https://api.npmjs.org/downloads/point/last-month/${p.name}`).catch(() => null);
    entry = { ...entry, downloads: d?.downloads ?? entry.downloads };
  }
  return { version: p.version, entry, downloadsAt: stale ? now.toISOString() : cached!.downloadsAt };
}

// --- GitHub --------------------------------------------------------------------------------

type Repo = { full_name: string; owner: { login: string }; name: string; default_branch: string; fork: boolean; archived: boolean };

async function githubCandidates(deps: IndexerDeps): Promise<Repo[]> {
  const out: Repo[] = [];
  for (let page = 1; page <= 10; page++) {
    const r = await json<{ items: Repo[]; total_count: number }>(deps, `https://api.github.com/search/repositories?q=${encodeURIComponent(`topic:${KEYWORD} fork:false archived:false`)}&per_page=100&page=${page}`, gh(deps));
    if (!r) break;
    out.push(...r.items.filter((x) => !x.fork && !x.archived));
    if (page * 100 >= r.total_count) break;
  }
  return out;
}
const gh = (deps: IndexerDeps): Record<string, string> => ({ accept: "application/vnd.github+json", ...(deps.githubToken ? { authorization: `Bearer ${deps.githubToken}` } : {}) });

/** Every package in a repo at one commit: each package.json (outside node_modules) that parses as a Noveo manifest. */
async function repoEntries(deps: IndexerDeps, repo: Repo, head: string, published: string): Promise<IndexEntry[]> {
  const tree = await json<{ tree: Array<{ path: string; type: string; sha: string }>; truncated: boolean }>(deps, `https://api.github.com/repos/${repo.full_name}/git/trees/${head}?recursive=1`, gh(deps));
  if (!tree || tree.truncated) return [];
  const blobs = tree.tree.filter((e) => e.type === "blob" && !e.path.split("/").includes("node_modules"));
  const out: IndexEntry[] = [];
  for (const pj of blobs.filter((e) => e.path === "package.json" || e.path.endsWith("/package.json")).slice(0, 50)) {
    const subdir = pj.path === "package.json" ? undefined : pj.path.slice(0, -"/package.json".length);
    const res = await deps.fetch(`https://cdn.jsdelivr.net/gh/${repo.full_name}@${head}/${pj.path}`);
    if (!res.ok) continue;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if ((await gitBlobSha(bytes)) !== pj.sha) { deps.log?.(`git ${repo.full_name} ${pj.path}: doesn't match its commit`); continue; }
    let pkg: unknown;
    try { pkg = JSON.parse(new TextDecoder().decode(bytes)); } catch { continue; }
    if (!pkg || typeof pkg !== "object" || !("engines" in pkg) || !(pkg as { engines?: { noveo?: unknown } }).engines?.noveo) continue;
    const checked = parseManifest(pkg);
    if (!checked.ok) { deps.log?.(`git ${repo.full_name}/${subdir ?? ""}: ${checked.errors.slice(0, 2).join("; ")}`); continue; }
    const prefix = subdir ? `${subdir}/` : "";
    const files = blobs.filter((b) => b.path.startsWith(prefix)).map((b) => b.path.slice(prefix.length));
    const source: Source = { kind: "git", host: "github.com", owner: repo.owner.login, repo: repo.name, ref: head, ...(subdir ? { subdir } : {}) };
    out.push(entryFor(source, checked.manifest, files, { downloads: 0, published }));
  }
  return out;
}

// --- the run -------------------------------------------------------------------------------

/** One indexing run: reads both sources, reuses what hasn't moved, writes the index and the state. */
export async function runIndexer(deps: IndexerDeps): Promise<{ total: number; npm: number; git: number; failed: string[] }> {
  const now = deps.now?.() ?? new Date();
  const prev = (await deps.store.getJson<State>(STATE)) ?? { npm: {}, git: {} };
  const next: State = { npm: {}, git: {} };
  const failed: string[] = [];

  for (const p of await npmCandidates(deps)) {
    try { next.npm[p.name] = await npmEntry(deps, p, prev.npm[p.name], now); }
    catch (e) { failed.push(`npm:${p.name}`); deps.log?.(`npm ${p.name}: ${(e as Error).message}`); if (prev.npm[p.name]) next.npm[p.name] = prev.npm[p.name]; }
  }

  for (const repo of await githubCandidates(deps)) {
    try {
      const c = await json<{ sha: string; commit: { committer?: { date?: string } } }>(deps, `https://api.github.com/repos/${repo.full_name}/commits/${encodeURIComponent(repo.default_branch)}`, gh(deps));
      if (!c) continue;
      const cached = prev.git[repo.full_name];
      next.git[repo.full_name] = cached?.head === c.sha ? cached : { head: c.sha, entries: await repoEntries(deps, repo, c.sha, c.commit.committer?.date ?? now.toISOString()) };
    } catch (e) {
      failed.push(`git:${repo.full_name}`);
      deps.log?.(`git ${repo.full_name}: ${(e as Error).message}`);
      if (prev.git[repo.full_name]) next.git[repo.full_name] = prev.git[repo.full_name];
    }
  }

  const npm = Object.values(next.npm).flatMap((c) => (c.entry ? [c.entry] : []));
  const git = Object.values(next.git).flatMap((c) => c.entries);
  // One entry per id: an npm package and a repo can't share one, but a repo can't list twice either.
  const all = [...new Map([...npm, ...git].map((e) => [e.id, e])).values()];
  const { meta, pages } = paginate(all, 200, now);
  for (const p of pages) await deps.store.putJson(`index/page-${p.page}.json`, p, { cacheSeconds: 300 });
  await deps.store.putJson("index/meta.json", meta, { cacheSeconds: 300 });
  await deps.store.putJson(STATE, next);
  return { total: all.length, npm: npm.length, git: git.length, failed };
}
