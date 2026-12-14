// Noveo Connect: a visitor's live WordPress site, linked to this browser through the Noveo
// Connect plugin (wordpress/noveo-connect). Noveo pulls a copy of the site and pushes one
// plugin's or theme's folder back, straight from this tab to the site (netFetch: the browser
// first, the visitor's own extension or Relay only if the site blocks browsers). Nothing goes
// through Noveo's servers.
//
// Linking works like OAuth with PKCE, because this page is cross-origin isolated and a popup
// can't post back to it: the site's Tools > Noveo page gets only the SHA-256 of a secret kept
// here; once the administrator allows it, the popup lands on /oauth/callback with a one-time
// code, and the secret plus that code buy the token (POST /claim). The token is kept in this
// browser's IndexedDB (`wp.sites`) and never logged or put in a URL.
import { unzip } from "fflate";
import { netFetch } from "@/net";
import { kv } from "@/ui/kv";
import { popupFlow } from "@/ui/oauth/core";
import type { FileEntry } from "./protocol";
import { apiUrl, classifyProbe, normalizeAddress, pairUrl, pushBody, randomHex, sha256Hex, siteFromApiUrl, SiteError, type RestStyle } from "./connectCore";

export { SiteError, normalizeAddress, isSafePath, isSiteFolder, withinFolder, pushBody, type SiteErrorCode, type RestStyle } from "./connectCore";

const KEY = "wp.sites";

type Stored = { token: string; wp: string; php: string; linkedAt: number; rest: RestStyle };

export type LinkedSite = {
  /** The site's address, as Noveo reaches it ("https://example.com"). */
  site: string;
  wp: string;
  php: string;
  token: string;
  rest: RestStyle;
  linkedAt: number;
};

/** A linked site without its token, for lists. */
export type SiteSummary = Omit<LinkedSite, "token">;

export type SiteInfo = {
  wp: string;
  php: string;
  site: string;
  /** The active theme's folder (stylesheet). */
  theme: string;
  plugins: { file: string; name: string; version: string; active: boolean }[];
  sizes: { uploads: number; db: number };
};

export type Backup = { name: string; size: number; created: string };

const hostOf = (site: string) => new URL(site).host;
const isAbort = (e: unknown) => (e as Error)?.name === "AbortError";

async function load(): Promise<Record<string, Stored>> {
  return (await kv.get<Record<string, Stored>>(KEY)) ?? {};
}

/**
 * Finds WordPress and Noveo Connect at `address`. Resolves with the site's address (after any
 * redirect) and its REST style; throws a SiteError "no-plugin", "not-wordpress" or "blocked".
 */
export async function findSite(address: string, signal?: AbortSignal): Promise<{ site: string; rest: RestStyle }> {
  const typed = normalizeAddress(address);
  let wordpress = false;
  let reached = false;
  let cause: unknown;
  for (const rest of ["pretty", "query"] as const) {
    let r: Response;
    try {
      r = await netFetch(apiUrl(typed, rest, "/info"), { credentials: "omit", cache: "no-store", signal });
    } catch (e) {
      if (isAbort(e)) throw e;
      cause = e;
      continue;
    }
    reached = true;
    const kind = classifyProbe(await r.json().catch(() => null));
    if (kind === "plugin") return { site: r.redirected && r.url ? siteFromApiUrl(r.url, rest) : typed, rest };
    if (kind === "wordpress") wordpress = true;
  }
  if (wordpress) throw new SiteError("no-plugin", "WordPress is there, but Noveo Connect isn't yet.");
  if (!reached) throw new SiteError("blocked", `Couldn't reach ${hostOf(typed)} from this browser.`, { cause });
  throw new SiteError("not-wordpress", `${hostOf(typed)} doesn't look like a WordPress site.`);
}

/**
 * Links a site: opens its Tools > Noveo page in a popup for the administrator to allow, then
 * claims the token and keeps it in this browser. Call it straight from a click, so the popup
 * isn't blocked. Rejects with a SiteError ("cancelled" when they say no, or `signal` aborts).
 */
export function pairSite(address: string, { signal }: { signal?: AbortSignal } = {}): Promise<LinkedSite> {
  let found: { site: string; rest: RestStyle } | undefined;
  let secret = "";
  return popupFlow(async (w, state) => {
    found = await findSite(address, signal);
    secret = randomHex();
    w.location.href = pairUrl(found.site, { origin: location.origin, nonce: state, challenge: await sha256Hex(secret) });
  }, { signal }).then(
    async (back) => {
      if (!found) throw new SiteError("failed", "Linking didn't start.");
      const code = back.get("code");
      if (back.get("error") || !code) throw new SiteError("cancelled", "You cancelled in WordPress.");
      const linked = await claim(found.site, found.rest, code, secret, signal);
      await kv.set(KEY, { ...(await load()), [linked.site]: { token: linked.token, wp: linked.wp, php: linked.php, linkedAt: linked.linkedAt, rest: linked.rest } satisfies Stored });
      return linked;
    },
    (e) => {
      if (e instanceof SiteError) throw e;
      if (isAbort(e)) throw new SiteError("cancelled", "Linking was cancelled.");
      // popupFlow's own errors: a blocked popup or a ten-minute wait with no answer.
      const msg = String((e as Error)?.message ?? "");
      if (/pop-?ups/i.test(msg)) throw new SiteError("blocked", "Your browser blocked the window. Allow pop-ups for Noveo and try again.", { cause: e });
      if (/timed out/i.test(msg)) throw new SiteError("cancelled", "Nothing came back from WordPress.", { cause: e });
      throw new SiteError("failed", msg || "Linking didn't finish.", { cause: e });
    },
  );
}

async function claim(site: string, rest: RestStyle, code: string, secret: string, signal?: AbortSignal): Promise<LinkedSite> {
  let r: Response;
  try {
    r = await netFetch(apiUrl(site, rest, "/claim"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, secret }),
      credentials: "omit",
      cache: "no-store",
      signal,
    });
  } catch (e) {
    if (isAbort(e)) throw new SiteError("cancelled", "Linking was cancelled.");
    throw new SiteError("blocked", `Couldn't reach ${hostOf(site)} from this browser.`, { cause: e });
  }
  const body = (await r.json().catch(() => null)) as { token?: unknown; wp?: unknown; php?: unknown; message?: unknown } | null;
  if (!r.ok || typeof body?.token !== "string") {
    throw new SiteError("failed", typeof body?.message === "string" ? body.message : "WordPress didn't finish linking. Try again.");
  }
  return { site, rest, token: body.token, wp: String(body.wp ?? ""), php: String(body.php ?? ""), linkedAt: Date.now() };
}

/** The sites linked in this browser, newest first, without their tokens. */
export async function linkedSites(): Promise<SiteSummary[]> {
  return Object.entries(await load())
    .map(([site, s]) => ({ site, wp: s.wp, php: s.php, rest: s.rest, linkedAt: s.linkedAt }))
    .sort((a, b) => b.linkedAt - a.linkedAt);
}

/** Forgets a site in this browser. Its Tools > Noveo page still lists the link until it's revoked there. */
export async function unlinkSite(site: string): Promise<void> {
  const all = await load();
  if (!(site in all)) return;
  delete all[site];
  await kv.set(KEY, all);
}

/** A request to a linked site's Noveo Connect API; failures become SiteErrors. */
async function call(site: string, route: string, init: { method?: string; body?: string; params?: Record<string, string>; signal?: AbortSignal } = {}): Promise<Response> {
  const entry = (await load())[site];
  if (!entry) throw new SiteError("unlinked", "This site isn't linked in this browser.");
  const headers: Record<string, string> = { "X-Noveo-Token": entry.token };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  let r: Response;
  try {
    r = await netFetch(apiUrl(site, entry.rest, route, init.params), {
      method: init.method ?? "GET",
      headers,
      body: init.body,
      credentials: "omit",
      cache: "no-store",
      signal: init.signal,
    });
  } catch (e) {
    if (isAbort(e)) throw e;
    throw new SiteError("blocked", `Couldn't reach ${hostOf(site)} from this browser.`, { cause: e });
  }
  if (r.ok) return r;
  const body = (await r.json().catch(() => null)) as { message?: unknown; data?: { backup?: unknown } } | null;
  if (r.status === 401) throw new SiteError("unlinked", "This site no longer knows this browser. Link it again.");
  const backup = typeof body?.data?.backup === "string" ? body.data.backup : undefined;
  throw new SiteError("failed", typeof body?.message === "string" ? body.message : `${hostOf(site)} answered ${r.status}.`, { backup });
}

export async function siteInfo(site: string, signal?: AbortSignal): Promise<SiteInfo> {
  return (await call(site, "/info", { signal })).json();
}

/** wp-content as files (paths relative to it), without caches, backups and, unless asked, uploads. */
export async function pullFiles(site: string, { uploads = false, signal }: { uploads?: boolean; signal?: AbortSignal } = {}): Promise<FileEntry[]> {
  const r = await call(site, "/export/files", { params: { uploads: uploads ? "1" : "0" }, signal });
  const zip = new Uint8Array(await r.arrayBuffer());
  const files = await new Promise<Record<string, Uint8Array>>((resolve, reject) => {
    unzip(zip, (err, data) => (err ? reject(new SiteError("failed", "The site's files came back damaged.", { cause: err })) : resolve(data)));
  });
  return Object.entries(files)
    .filter(([path]) => !path.endsWith("/"))
    .map(([path, data]) => ({ path, data }));
}

/** The site's tables (its own prefix only) as a MySQL dump. */
export async function pullDatabase(site: string, signal?: AbortSignal): Promise<Uint8Array> {
  const r = await call(site, "/export/db", { signal });
  return new Uint8Array(await r.arrayBuffer());
}

/**
 * Replaces files in one "plugins/<slug>" or "themes/<slug>" folder (paths relative to it).
 * The site zips the folder first; `backup` names that zip, or is null for a folder that
 * didn't exist yet.
 */
export async function pushFolder(site: string, folder: string, write: FileEntry[], remove: string[], signal?: AbortSignal): Promise<{ backup: string | null }> {
  const r = await call(site, "/push", { method: "POST", body: pushBody(folder, write, remove), signal });
  const body = (await r.json()) as { backup?: string | null };
  return { backup: body.backup ?? null };
}

/** Puts a folder back as a backup had it. The folder as it was just before is backed up too. */
export async function rollback(site: string, backup: string, signal?: AbortSignal): Promise<{ restored: string; backup: string | null }> {
  const r = await call(site, "/rollback", { method: "POST", body: JSON.stringify({ backup }), signal });
  const body = (await r.json()) as { restored: string; backup?: string | null };
  return { restored: body.restored, backup: body.backup ?? null };
}

/** The site's Noveo backups, newest first. */
export async function listBackups(site: string, signal?: AbortSignal): Promise<Backup[]> {
  return (await call(site, "/backups", { signal })).json();
}
