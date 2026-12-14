// The pure half of Noveo Connect (src/wp/connect.ts): addresses, REST URLs, path checks and the
// push body. No browser or app imports, so `node --test` loads it directly
// (scripts/wp-connect.test.mjs). The rules match the plugin's own (wordpress/noveo-connect).
import type { FileEntry } from "./protocol";

export type SiteErrorCode = "no-plugin" | "not-wordpress" | "blocked" | "cancelled" | "unlinked" | "failed";

/** A Noveo Connect failure a person can read, with a code the UI can act on. */
export class SiteError extends Error {
  code: SiteErrorCode;
  /** After a push or rollback that failed partway: the backup made before it, to roll back to. */
  backup?: string;
  constructor(code: SiteErrorCode, message: string, options?: { cause?: unknown; backup?: string }) {
    super(message, options);
    this.name = "SiteError";
    this.code = code;
    if (options?.backup) this.backup = options.backup;
  }
}

/** How a site's REST API is reached: /wp-json/… or, without pretty permalinks, ?rest_route=/… */
export type RestStyle = "pretty" | "query";

/**
 * A site's address as typed ("example.com/blog/wp-admin/") as its home URL
 * ("https://example.com/blog"): https by default, no query or hash, no trailing slash or
 * wp-admin. Throws a SiteError for anything that isn't a web address.
 */
export function normalizeAddress(input: string): string {
  let text = input.trim();
  if (!text) throw new SiteError("not-wordpress", "Enter your site's address.");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `https://${text}`;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new SiteError("not-wordpress", "That doesn't look like a web address.");
  }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.hostname || url.username || url.password) {
    throw new SiteError("not-wordpress", "That doesn't look like a web address.");
  }
  const path = url.pathname
    .replace(/\/(wp-admin|wp-login\.php|wp-json)(\/.*)?$/i, "")
    .replace(/\/index\.php$/i, "")
    .replace(/\/+$/, "");
  return url.origin + path;
}

/** A Noveo Connect route ("/info") on `site`, in the site's REST style, with query parameters. */
export function apiUrl(site: string, rest: RestStyle, route: string, params: Record<string, string> = {}): string {
  const url = rest === "pretty" ? new URL(`${site}/wp-json/noveo/v1${route}`) : new URL(`${site}/`);
  if (rest === "query") url.searchParams.set("rest_route", `/noveo/v1${route}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return url.toString();
}

/** The site's home URL from where a probe of /noveo/v1/info ended up after redirects (http → https, a www host). */
export function siteFromApiUrl(url: string, rest: RestStyle): string {
  const u = new URL(url);
  const path = rest === "pretty" ? u.pathname.replace(/\/wp-json\/noveo\/v1\/info\/?$/, "") : u.pathname.replace(/\/(index\.php)?$/, "");
  return u.origin + path.replace(/\/+$/, "");
}

/** The Tools > Noveo page that asks the site's administrator to allow this browser. */
export function pairUrl(site: string, p: { origin: string; nonce: string; challenge: string }): string {
  const url = new URL(`${site}/wp-admin/tools.php`);
  url.searchParams.set("page", "noveo-connect");
  url.searchParams.set("pair", "1");
  url.searchParams.set("origin", p.origin);
  url.searchParams.set("nonce", p.nonce);
  url.searchParams.set("challenge", p.challenge);
  return url.toString();
}

/**
 * What an unauthenticated GET of /noveo/v1/info says about a site: the plugin answers with
 * its own `noveo_` error, WordPress without it with `rest_…` (rest_no_route), anything else
 * isn't a WordPress REST API.
 */
export function classifyProbe(body: unknown): "plugin" | "wordpress" | "other" {
  const code = (body as { code?: unknown } | null)?.code;
  if (typeof code !== "string") return "other";
  if (code.startsWith("noveo_")) return "plugin";
  return code.startsWith("rest_") ? "wordpress" : "other";
}

/** "plugins/<slug>" or "themes/<slug>", the only folders a push may change. */
export function isSiteFolder(folder: string): boolean {
  return /^(plugins|themes)\/[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(folder) && folder !== "plugins/noveo-connect";
}

/** A path relative to a folder that can't leave it: no "..", ".", empty parts, leading "/", "\", ":" or NUL. */
export function isSafePath(path: string): boolean {
  if (!path || path.length > 1024 || /[\\\0:]/.test(path) || path.startsWith("/")) return false;
  return path.split("/").every((s) => s !== "" && s !== "." && s !== "..");
}

/**
 * Files under wp-content (the project's paths) narrowed to one folder, with paths made
 * relative to it: withinFolder("plugins/a", [{ path: "plugins/a/a.php" }]) → [{ path: "a.php" }].
 */
export function withinFolder(folder: string, files: FileEntry[]): FileEntry[] {
  const prefix = `${folder}/`;
  return files.filter((f) => f.path.startsWith(prefix)).map((f) => ({ path: f.path.slice(prefix.length), data: f.data }));
}

/** Base64 in 24 KiB pieces (a multiple of 3, so the pieces join), never one giant string spread. */
export function toBase64(bytes: Uint8Array): string {
  const CHUNK = 3 * 8192;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK) {
    parts.push(btoa(String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK) as unknown as number[])));
  }
  return parts.join("");
}

/** The JSON body of POST /push, checked as the plugin checks it. Throws a SiteError when a path or the folder is unsafe. */
export function pushBody(folder: string, write: FileEntry[], remove: string[]): string {
  if (!isSiteFolder(folder)) throw new SiteError("failed", `${folder} isn't a plugin or theme folder.`);
  const bad = [...write.map((f) => f.path), ...remove].find((p) => !isSafePath(p));
  if (bad !== undefined) throw new SiteError("failed", `${bad || "An empty path"} can't be sent.`);
  return JSON.stringify({ folder, write: write.map((f) => ({ path: f.path, data: toBase64(f.data) })), remove });
}

export const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

/** 32 random bytes as hex: the pairing secret. */
export const randomHex = () => toHex(crypto.getRandomValues(new Uint8Array(32)));

/** SHA-256 of a string's UTF-8, as hex (the plugin's `hash('sha256', $secret)`). */
export async function sha256Hex(text: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));
}
