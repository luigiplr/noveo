// The package hub's indexer: every 30 minutes (a Cron Trigger, infra/hub.tf) it merges npm's
// search for the keyword noveo-plugin (or noveo-package, its name before 1.1) and GitHub's search
// for the same topics, checks
// each manifest with the same zod schema the tab uses (src/plugins/manifest.ts), records the exact
// version or commit, monthly downloads, publish time and part counts, and writes the index in
// pages (src/plugins/hubIndex.ts) to R2, where the tab and the public pages read it.
//
// Self-listing, no review gate: anything that lists itself and has a valid manifest is listed;
// forks, archived repos and invalid manifests are left out. featured.json marks the reviewed
// pins. An npm package is read again only when its version moves (downloads once a day).
//
// GitHub needs no token. Discovery is a couple of unauthenticated search calls per run (a 403
// or 429 skips GitHub for this run and keeps the last listing). Stars, description, fork and
// archived come from the search result. A repo's HEAD comes from git's smart HTTP ref
// advertisement (./gitRefs.ts, no API quota), and a repo is read again only when it moves;
// then its file list comes from jsDelivr's listing and its package.json files from
// raw.githubusercontent.com, both at that commit. A GITHUB_TOKEN, if set, only raises the
// search limit.
//
// npm: the registry's search, with packages.ecosyste.ms as a fallback when it fails.
//
// Everything it touches is passed in (IndexerDeps), so it runs under `node --test`.
import { REVIEWED, versionInfo } from "../../src/plugins/catalog";
import { paginate, withTodaysKinds, type IndexEntry } from "../../src/plugins/hubIndex";
import { isCompatible, KEYWORDS, parseManifest, type Manifest } from "../../src/plugins/manifest";
import { countParts, partTypes, resolveParts, type Parts } from "../../src/plugins/parts";
import { formatSource, pluginId, type Source } from "../../src/plugins/source";
import { githubHead } from "./gitRefs";

export type Store = {
  getJson<T>(key: string): Promise<T | null>;
  putJson(key: string, value: unknown, opts?: { cacheSeconds?: number }): Promise<void>;
};

export type IndexerDeps = {
  fetch: typeof fetch;
  /** Where the public index goes (the bucket hub.noveo.dev serves). */
  store: Store;
  /** Where the indexer keeps its own bookkeeping, kept out of the public bucket. Defaults to `store` (tests). */
  state?: Store;
  /** Optional: raises GitHub's search limit. Nothing else needs it. */
  githubToken?: string;
  now?: () => Date;
  log?: (line: string) => void;
};

/** `v`: the entry format; an older one is read again (v2 reads templates' template.json). */
type NpmCache = { version: string; entry: IndexEntry | null; downloadsAt: string; v?: number };
const NPM_CACHE_V = 2;
type GitCache = { head: string; entries: IndexEntry[] };
type State = { npm: Record<string, NpmCache>; git: Record<string, GitCache> };

const DAY = 86_400_000;
const STATE = "state/indexer.json";
const USER_AGENT = "noveo-hub-indexer (+https://github.com/luigiplr/noveo)";

/** GitHub asked us to slow down (403 or 429): skip it this run. */
class Backoff extends Error {}

function authorOf(m: Manifest): string | undefined {
  return typeof m.author === "string" ? m.author.replace(/\s*[<(].*$/, "").trim() || undefined : m.author?.name;
}
const repoUrl = (m: Manifest) => (typeof m.repository === "string" ? m.repository : m.repository?.url)?.replace(/^git\+/, "").replace(/\.git$/, "");
const slug = (s: string) => s.toLowerCase().replace(/^@[^/]+\//, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

/** One index entry from a checked manifest and its file list. */
function entryFor(source: Source, m: Manifest, files: string[], extra: { downloads: number; published: string; stars?: number; description?: string }): IndexEntry {
  const parts: Parts = resolveParts(m, files);
  return {
    id: pluginId(source),
    source: formatSource(source),
    name: m.name,
    displayName: m.noveo.displayName,
    description: m.description || extra.description || "",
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
    ...(extra.stars !== undefined ? { stars: extra.stars } : {}),
    published: extra.published,
    image: m.noveo.image,
    video: m.noveo.video,
    homepage: m.homepage,
    repository: repoUrl(m),
    reviewed: REVIEWED.includes(formatSource(source)),
    compatible: isCompatible(m),
  };
}

/**
 * Each template's name and description from its template.json, when it has one, read from
 * jsDelivr at the same pinned version or commit (`base`). Without one, the folder's name stays.
 */
async function withTemplateMeta(deps: IndexerDeps, entry: IndexEntry, base: string, files: string[]): Promise<IndexEntry> {
  const templates = await Promise.all(entry.templates.map(async (tp) => {
    if (!files.includes(`${tp.path}/template.json`)) return tp;
    const meta = await json<{ name?: unknown; description?: unknown }>(deps, `${base}/${tp.path}/template.json`).catch(() => null);
    const name = typeof meta?.name === "string" && meta.name.trim() ? meta.name.trim().slice(0, 80) : tp.name;
    const description = typeof meta?.description === "string" ? meta.description.trim().slice(0, 200) : tp.description;
    return { ...tp, name, description };
  }));
  return { ...entry, templates };
}

async function json<T>(deps: IndexerDeps, url: string, headers: Record<string, string> = {}): Promise<T | null> {
  const res = await deps.fetch(url, { headers: { "user-agent": USER_AGENT, ...headers } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status} for ${url}`);
  return (await res.json()) as T;
}

// --- npm -----------------------------------------------------------------------------------

type NpmCandidate = { name: string; version: string; date?: string };
type NpmHit = { package: { name: string; version: string; date?: string; keywords?: string[] } };

async function npmSearch(deps: IndexerDeps): Promise<NpmCandidate[]> {
  const out = new Map<string, NpmCandidate>();
  for (const keyword of KEYWORDS) {
    for (let from = 0; from < 5000; from += 250) {
      const r = await json<{ objects: NpmHit[]; total: number }>(deps, `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(`keywords:${keyword}`)}&size=250&from=${from}`);
      if (!r) break;
      for (const p of r.objects.map((o) => o.package)) if (p.keywords?.includes(keyword)) out.set(p.name, p);
      if (from + 250 >= r.total) break;
    }
  }
  return [...out.values()];
}

/** packages.ecosyste.ms's keyword listing, for when npm's search is down. */
async function ecosystemsSearch(deps: IndexerDeps): Promise<NpmCandidate[]> {
  const out = new Map<string, NpmCandidate>();
  for (const keyword of KEYWORDS) {
    const r = await json<{ packages?: Array<{ name: string; ecosystem: string; latest_release_number?: string | null; latest_release_published_at?: string | null }> }>(
      deps, `https://packages.ecosyste.ms/api/v1/keywords/${keyword}?per_page=1000`);
    for (const p of r?.packages ?? []) {
      if (p.ecosystem === "npm" && p.latest_release_number) out.set(p.name, { name: p.name, version: p.latest_release_number, date: p.latest_release_published_at ?? undefined });
    }
  }
  return [...out.values()];
}

async function npmCandidates(deps: IndexerDeps): Promise<NpmCandidate[] | null> {
  try {
    return await npmSearch(deps);
  } catch (e) {
    deps.log?.(`npm search failed (${(e as Error).message}); trying packages.ecosyste.ms`);
    try { return await ecosystemsSearch(deps); } catch (e2) { deps.log?.(`packages.ecosyste.ms failed too: ${(e2 as Error).message}`); return null; }
  }
}

async function npmEntry(deps: IndexerDeps, p: NpmCandidate, cached: NpmCache | undefined, now: Date): Promise<NpmCache> {
  const fresh = cached && cached.version === p.version && cached.v === NPM_CACHE_V;
  let entry = fresh ? cached.entry : null;
  if (!fresh) {
    const info = await versionInfo(p.name, p.version, { fetch: deps.fetch });
    if (!info.manifest.ok) {
      deps.log?.(`npm ${p.name}@${p.version}: ${info.manifest.errors.slice(0, 2).join("; ")}`);
      return { version: p.version, entry: null, downloadsAt: now.toISOString(), v: NPM_CACHE_V };
    }
    const listing = await json<{ files: Array<{ name: string }> }>(deps, `https://data.jsdelivr.com/v1/packages/npm/${p.name}@${p.version}?structure=flat`);
    const files = (listing?.files ?? []).map((f) => f.name.replace(/^\//, ""));
    entry = entryFor({ kind: "npm", name: p.name, version: p.version }, info.manifest.manifest, files, { downloads: 0, published: p.date ?? now.toISOString() });
    entry = await withTemplateMeta(deps, entry, `https://cdn.jsdelivr.net/npm/${p.name}@${p.version}`, files);
  }
  if (!entry) return { version: p.version, entry: null, downloadsAt: cached?.downloadsAt ?? now.toISOString(), v: NPM_CACHE_V };
  const stale = !fresh || now.getTime() - Date.parse(cached.downloadsAt) > DAY;
  if (stale) {
    const d = await json<{ downloads?: number }>(deps, `https://api.npmjs.org/downloads/point/last-month/${p.name}`).catch(() => null);
    entry = { ...entry, downloads: d?.downloads ?? entry.downloads };
  }
  return { version: p.version, entry, downloadsAt: stale ? now.toISOString() : cached.downloadsAt, v: NPM_CACHE_V };
}

// --- GitHub --------------------------------------------------------------------------------

type Repo = { full_name: string; owner: { login: string }; name: string; fork: boolean; archived: boolean; stargazers_count?: number; description?: string | null; pushed_at?: string };

async function githubCandidates(deps: IndexerDeps): Promise<Repo[]> {
  const out = new Map<string, Repo>();
  for (const keyword of KEYWORDS) {
    // Without a token the search API allows 10 calls a minute: two pages per keyword is plenty for now.
    for (let page = 1; page <= (deps.githubToken ? 10 : 2); page++) {
      const res = await deps.fetch(`https://api.github.com/search/repositories?q=${encodeURIComponent(`topic:${keyword} fork:false archived:false`)}&per_page=100&page=${page}`, {
        headers: { "user-agent": USER_AGENT, accept: "application/vnd.github+json", ...(deps.githubToken ? { authorization: `Bearer ${deps.githubToken}` } : {}) },
      });
      if (res.status === 403 || res.status === 429) throw new Backoff(`GitHub search answered ${res.status}`);
      if (!res.ok) throw new Error(`GitHub search answered ${res.status}`);
      const r = (await res.json()) as { items: Repo[]; total_count: number };
      for (const x of r.items) if (!x.fork && !x.archived) out.set(x.full_name, x);
      if (page * 100 >= r.total_count) break;
    }
  }
  return [...out.values()];
}

/** Every package in a repo at one commit: each package.json (outside node_modules) with engines.noveo that parses. */
async function repoEntries(deps: IndexerDeps, repo: Repo, head: string, published: string): Promise<IndexEntry[]> {
  const listing = await json<{ files: Array<{ name: string }> }>(deps, `https://data.jsdelivr.com/v1/packages/gh/${repo.full_name}@${head}?structure=flat`);
  const paths = (listing?.files ?? []).map((f) => f.name.replace(/^\//, "")).filter((p) => !p.split("/").includes("node_modules"));
  const out: IndexEntry[] = [];
  for (const pj of paths.filter((p) => p === "package.json" || p.endsWith("/package.json")).slice(0, 50)) {
    const subdir = pj === "package.json" ? undefined : pj.slice(0, -"/package.json".length);
    // raw.githubusercontent.com at the commit: the file as that commit has it, no API quota.
    const res = await deps.fetch(`https://raw.githubusercontent.com/${repo.full_name}/${head}/${pj}`, { headers: { "user-agent": USER_AGENT } });
    if (!res.ok) continue;
    let pkg: unknown;
    try { pkg = JSON.parse(await res.text()); } catch { continue; }
    if (!pkg || typeof pkg !== "object" || !(pkg as { engines?: { noveo?: unknown } }).engines?.noveo) continue;
    const checked = parseManifest(pkg);
    if (!checked.ok) { deps.log?.(`git ${repo.full_name}/${subdir ?? ""}: ${checked.errors.slice(0, 2).join("; ")}`); continue; }
    const prefix = subdir ? `${subdir}/` : "";
    const files = paths.filter((p) => p.startsWith(prefix)).map((p) => p.slice(prefix.length));
    const source: Source = { kind: "git", host: "github.com", owner: repo.owner.login, repo: repo.name, ref: head, ...(subdir ? { subdir } : {}) };
    const entry = entryFor(source, checked.manifest, files, { downloads: 0, published, stars: repo.stargazers_count, description: repo.description ?? undefined });
    out.push(await withTemplateMeta(deps, entry, `https://cdn.jsdelivr.net/gh/${repo.full_name}@${head}${subdir ? `/${subdir}` : ""}`, files));
  }
  return out;
}

// --- the run -------------------------------------------------------------------------------

/** One indexing run: reads both sources, reuses what hasn't moved, writes the index and the state. */
export async function runIndexer(deps: IndexerDeps): Promise<{ total: number; npm: number; git: number; failed: string[]; skipped: string[] }> {
  const now = deps.now?.() ?? new Date();
  const prev = (await (deps.state ?? deps.store).getJson<State>(STATE)) ?? { npm: {}, git: {} };
  const next: State = { npm: {}, git: {} };
  const failed: string[] = [];
  const skipped: string[] = [];

  const npmFound = await npmCandidates(deps);
  if (!npmFound) { skipped.push("npm"); next.npm = prev.npm; }
  for (const p of npmFound ?? []) {
    try { next.npm[p.name] = await npmEntry(deps, p, prev.npm[p.name], now); }
    catch (e) { failed.push(`npm:${p.name}`); deps.log?.(`npm ${p.name}: ${(e as Error).message}`); const kept = prev.npm[p.name]; if (kept) next.npm[p.name] = kept; }
  }

  let repos: Repo[] | null = null;
  try { repos = await githubCandidates(deps); }
  catch (e) { deps.log?.(`GitHub skipped this run: ${(e as Error).message}`); skipped.push("github"); next.git = prev.git; }
  for (const repo of repos ?? []) {
    try {
      const head = await githubHead(deps.fetch, repo.owner.login, repo.name);
      if (!head) continue;
      const cached = prev.git[repo.full_name];
      next.git[repo.full_name] = cached?.head === head ? cached : { head, entries: await repoEntries(deps, repo, head, repo.pushed_at ?? now.toISOString()) };
    } catch (e) {
      failed.push(`git:${repo.full_name}`);
      deps.log?.(`git ${repo.full_name}: ${(e as Error).message}`);
      const kept = prev.git[repo.full_name];
      if (kept) next.git[repo.full_name] = kept;
    }
  }

  const npm = Object.values(next.npm).flatMap((c) => (c.entry ? [c.entry] : []));
  const git = Object.values(next.git).flatMap((c) => c.entries);
  // Cached entries from before 1.1 carry the old part kinds.
  const all = [...new Map([...npm, ...git].map((e) => [e.id, withTodaysKinds(e)])).values()];
  const { meta, pages } = paginate(all, 200, now);
  for (const p of pages) await deps.store.putJson(`index/page-${p.page}.json`, p, { cacheSeconds: 300 });
  await deps.store.putJson("index/meta.json", meta, { cacheSeconds: 300 });
  await (deps.state ?? deps.store).putJson(STATE, next);
  return { total: all.length, npm: npm.length, git: git.length, failed, skipped };
}
