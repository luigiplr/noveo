// Keys for programs in Linux that never enter Linux's memory. A CLI harness gets a placeholder
// in place of each key or token (noveo-sealed-…), and the page puts the real one back as the
// request leaves through the guest's network (src/guestFetch.ts answers every request the
// guest's proxy makes). Linux's memory then holds no key, so its snapshots can go on: the next
// visit resumes with next dev warm instead of starting it cold.
//
// This works only while the guest's HTTPS goes through the page. With Noveo Relay's Wisp
// server (direct mode) requests leave on the guest's own sockets, so the real values go in
// and snapshots stop for the rest of the boot, as before (src/linux.ts holdSnapshots).
//
// A placeholder is the SHA-256 of its value, so one key always gets the same one: a process
// that outlived a reload (in a restored snapshot) works again once a launch has sealed that key
// this visit. Keys and tokens are long random strings, so the hash gives nothing away.

const PREFIX = "noveo-sealed-";
const PLACEHOLDER = /noveo-sealed-[0-9a-f]{40}/g;
// Variables that hold a credential, by name; everything else is left as it is.
const SECRET_VAR = /(KEY|TOKEN|SECRET|PASSWORD)|^NOVEO_SIGNIN_/;
// Inside a JSON variable (OpenCode's config): the fields that hold one.
const SECRET_FIELD = /^(api_?key|token|access_?token|authorization|x-api-key)$/i;
// Values a program reads rather than sends: pi takes the ChatGPT account from the token's JWT.
const READ_IN_GUEST = new Set(["NOVEO_SIGNIN_OPENAI"]);

const sealed = new Map<string, string>();
let pageNet = false;

/** Whether the guest's HTTPS goes through the page now (src/guestNet.ts says once it is set up). */
export function setPageNet(on: boolean) { pageNet = on; }

async function placeholderOf(secret: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret)));
  const id = PREFIX + Array.from(hash.subarray(0, 20), (b) => b.toString(16).padStart(2, "0")).join("");
  sealed.set(id, secret);
  return id;
}

/** The credentials in a JSON value: the strings under a secret-named field, and every header value. */
function secretsInJson(value: unknown, out: Set<string>, inHeaders = false) {
  if (Array.isArray(value)) { for (const v of value) secretsInJson(v, out); return; }
  if (!value || typeof value !== "object") return;
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === "string") { if (inHeaders || SECRET_FIELD.test(k)) out.add(v); }
    else secretsInJson(v, out, k === "headers");
  }
}

/**
 * A launch's environment and arguments with each key and token swapped for its placeholder, or
 * null when it can't be done (the guest's network doesn't go through the page, or a value the
 * program reads itself): then the caller passes the real ones and stops snapshots.
 */
export async function sealLaunch<T extends { args: string[]; env: Record<string, string> }>(launch: T): Promise<T | null> {
  const secrets = new Set<string>();
  for (const [name, value] of Object.entries(launch.env)) {
    if (!value) continue;
    if (READ_IN_GUEST.has(name)) return null;
    if (SECRET_VAR.test(name)) secrets.add(value);
    else if (/^[[{]/.test(value)) { try { secretsInJson(JSON.parse(value), secrets); } catch { /* not JSON */ } }
  }
  // Short values aren't credentials (and would match too much as substrings).
  const list = [...secrets].filter((s) => s.length >= 8).sort((a, b) => b.length - a.length);
  if (!list.length) return launch;
  if (!pageNet) return null;
  const ids = await Promise.all(list.map(placeholderOf));
  const seal = (s: string) => list.reduce((out, secret, i) => out.split(secret).join(ids[i]!), s);
  return { ...launch, args: launch.args.map(seal), env: Object.fromEntries(Object.entries(launch.env).map(([k, v]) => [k, seal(v)])) };
}

/** A request's text with each placeholder this page made put back; unknown ones are left as they are. */
export function unseal(text: string): string {
  return text.includes(PREFIX) ? text.replace(PLACEHOLDER, (id) => sealed.get(id) ?? id) : text;
}
