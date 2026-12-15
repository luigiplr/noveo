// A project's sites: each place it is published, with an environment (production, preview,
// development), its own name on the host, when it updates, and its last deploys. Pure and
// import-free (types only), so scripts/deploy-sites.test.mjs runs it under node.
//
// Prefs saved before sites existed kept one record per provider (last, names, link, target);
// sitesOf() reads those as one Production site per provider, under the provider's id, so the
// first save after an update keeps every live link and Keep in sync where it was.
import type { DeployRecord, ProjectDeployPrefs, ProviderId, Site, SiteEnv, SiteUpdates } from "./types";

/** How many deploys a site remembers, for Roll back. */
export const HISTORY_MAX = 10;

/** What people see: the live site everyone opens, and links for trying changes first. */
export const ENV_LABEL: Record<SiteEnv, string> = { production: "Live site", preview: "Test link", development: "Dev link" };
export const ENVS: readonly SiteEnv[] = ["production", "preview", "development"];
export const UPDATES_LABEL: Record<SiteUpdates, string> = { click: "When I click Update", turn: "After each agent turn", change: "After every change" };

/** The project's sites: the saved ones, or the old per-provider records read as sites. */
export function sitesOf(prefs: ProjectDeployPrefs | null | undefined): Site[] {
  if (!prefs) return [];
  if (prefs.sites) return prefs.sites;
  const sites: Site[] = [];
  for (const [provider, rec] of Object.entries<DeployRecord | undefined>(prefs.last ?? {})) {
    if (!rec) continue;
    sites.push({
      id: provider,
      provider,
      name: prefs.names?.[provider] ?? hostLabel(rec.url),
      env: "production",
      updates: prefs.link?.provider === provider ? "change" : "click",
      history: [rec],
      ...(provider === "railway" && prefs.ids?.railway ? { ids: { railway: prefs.ids.railway } } : {}),
      createdAt: rec.at,
    });
  }
  // Keep in sync to a host never published to still syncs (it deploys on the next change).
  const link = prefs.link?.provider;
  if (link && !sites.some((s) => s.id === link) && prefs.names?.[link]) {
    sites.push({ id: link, provider: link, name: prefs.names[link], env: "production", updates: "change", history: [], createdAt: prefs.link?.since ?? 0 });
  }
  return sites;
}

/** The first label of a URL's host: "my-app" for https://my-app.vercel.app. */
const hostLabel = (url: string) => url.replace(/^https?:\/\//, "").split(/[./]/)[0] ?? "site";

/**
 * The Publish button's site: the chosen one while it exists; else, with several, the first that
 * isn't production (so a click never ships to production by default); else the only one.
 */
export function primaryOf(sites: Site[], primary?: string | null): Site | undefined {
  const chosen = primary ? sites.find((s) => s.id === primary) : undefined;
  if (chosen) return chosen;
  if (sites.length > 1) return sites.find((s) => s.env !== "production") ?? sites[0];
  return sites[0];
}

/** The environment a new site starts in: Production first, then Preview, then Development. */
export function nextEnv(sites: Site[]): SiteEnv {
  return ENVS.find((e) => !sites.some((s) => s.env === e)) ?? "preview";
}

/** What a new site in this environment does by default: production waits for a click. */
export const defaultUpdates = (env: SiteEnv): SiteUpdates => (env === "production" ? "click" : env === "preview" ? "turn" : "change");
/** Production never deploys on every change: Keep in sync is for the other environments. */
export const updatesAllowed = (env: SiteEnv, u: SiteUpdates) => !(env === "production" && u === "change");

/** A new site's id: the provider and a few random letters, unique in the list. */
function siteId(provider: ProviderId, sites: Site[], random: () => number = Math.random): string {
  for (;;) {
    const id = `${provider}-${Math.floor(random() * 36 ** 5).toString(36).padStart(5, "0")}`;
    if (!sites.some((s) => s.id === id)) return id;
  }
}

export function newSite(p: { provider: ProviderId; name: string; env: SiteEnv; sites: Site[]; now?: number; random?: () => number }): Site {
  return { id: siteId(p.provider, p.sites, p.random), provider: p.provider, name: p.name, env: p.env, updates: defaultUpdates(p.env), history: [], createdAt: p.now ?? Date.now() };
}

/** The site with a new deploy at the top of its history. */
export const withRecord = (site: Site, rec: DeployRecord): Site => ({ ...site, history: [rec, ...site.history].slice(0, HISTORY_MAX) });

/** A site's live deploy, if it has one. */
export const liveOf = (site: Site): DeployRecord | undefined => site.history[0];

/** Prefs with the sites written out, so the old per-provider fields stop being read. */
export function withSites(prefs: ProjectDeployPrefs, sites: Site[], primary = prefs.primary): ProjectDeployPrefs {
  return { ...prefs, sites, primary: primary && sites.some((s) => s.id === primary) ? primary : null };
}

/** One site changed (by id); the others as they were. */
export const patchSite = (sites: Site[], id: string, fn: (s: Site) => Site): Site[] => sites.map((s) => (s.id === id ? fn(s) : s));

/** The site a production site promotes from: the newest deploy among the other sites on the same host and name. */
export function promoteSource(sites: Site[], to: Site): { site: Site; rec: DeployRecord } | null {
  let best: { site: Site; rec: DeployRecord } | null = null;
  for (const s of sites) {
    if (s.id === to.id || s.provider !== to.provider || s.env === "production") continue;
    const rec = liveOf(s);
    if (rec && (!best || rec.at > best.rec.at)) best = { site: s, rec };
  }
  return best;
}

/** The newest non-production deploy, for "Preview is newer" on a production site. */
export function newerElsewhere(sites: Site[], prod: Site): Site | undefined {
  const mine = liveOf(prod)?.at ?? 0;
  return sites.find((s) => s.id !== prod.id && s.env !== "production" && (liveOf(s)?.at ?? 0) > mine);
}

export type PublishPlan =
  /** Nothing published yet, or its host needs setting up again: open the host picker. */
  | { kind: "pick" }
  /** Published before: the card, and an update to the same site. */
  | { kind: "update"; site: Site; last: DeployRecord };

/**
 * What a click on the Publish button does. `connected`: whether the site's host has a saved token
 * or account. `reachable`: whether the browser can call it (false only for a CORS-blocked host
 * with no extension or Relay). `hosts`: the targets that serve the app at a link.
 */
export function publishPlan(sites: Site[], primary: string | null | undefined, connected: (p: ProviderId) => boolean, reachable: (p: ProviderId) => boolean = () => true, hosts?: readonly ProviderId[]): PublishPlan {
  const site = primaryOf(sites.filter((s) => !hosts || hosts.includes(s.provider)), primary);
  const last = site && liveOf(site);
  if (!site || !last || !connected(site.provider) || !reachable(site.provider)) return { kind: "pick" };
  return { kind: "update", site, last };
}
