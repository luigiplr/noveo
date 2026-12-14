// JSON calls to a provider's API over the given fetch (the no-CORS tunnel, or a fixture).
// Errors carry the provider's own message; tokens never appear in them.
import { DeployError } from "./types";

/** An HTTP error from a provider, with its status. */
export class ApiError extends DeployError {
  constructor(readonly status: number, message: string, hint?: string) {
    super(message, hint);
  }
}

export type ApiInit = Omit<RequestInit, "body"> & { body?: unknown; raw?: BodyInit };

export async function api<T = unknown>(net: typeof fetch, url: string, token: string | null, init: ApiInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (token && !headers.has("authorization")) headers.set("authorization", `Bearer ${token}`);
  let body: BodyInit | undefined = init.raw;
  if (init.body !== undefined) {
    headers.set("content-type", "application/json");
    body = JSON.stringify(init.body);
  }
  let r: Response;
  try {
    const { body: _json, raw: _raw, ...rest } = init;
    r = await net(url, { ...rest, headers, body });
  } catch (e) {
    if ((e as Error).name === "AbortError" || init.signal?.aborted) throw new DeployError("Cancelled.");
    throw new DeployError(`Couldn't reach ${new URL(url).host}.`, (e as Error).message);
  }
  const text = await r.text();
  let json: unknown = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  if (!r.ok) throw new ApiError(r.status, `${new URL(url).host} answered ${r.status}: ${errorText(json, text)}`, hintFor(badToken(json) ? 401 : r.status));
  return json as T;
}

/** A provider's error body, as far as these read it (parsed JSON: any of it may be missing). */
type ErrorBody = { error?: unknown; errors?: Array<{ code?: unknown; message?: unknown }>; message?: unknown } | null | undefined;
const errorField = (json: unknown): { message?: unknown; invalidToken?: unknown } | null | undefined => {
  const error = (json as ErrorBody)?.error;
  return typeof error === "object" ? error : undefined;
};

/** The message in a Vercel, Cloudflare or Railway error body. */
export function errorText(json: unknown, text: string): string {
  const body = json as ErrorBody;
  const msg =
    errorField(json)?.message ??
    body?.errors?.map?.((e) => (e.code ? `${String(e.message)} (${String(e.code)})` : e.message)).join("; ") ??
    body?.message ??
    (typeof body?.error === "string" ? body.error : null) ??
    text.slice(0, 300);
  return String(msg || "no details").trim();
}

/** Vercel says 403 + invalidToken, Cloudflare 400 with an auth error code, for a token it refuses. */
const badToken = (json: unknown) => !!errorField(json)?.invalidToken || !!(json as ErrorBody)?.errors?.some?.((e) => typeof e?.code === "number" && [1000, 6003, 6111, 9106, 10000].includes(e.code));

export function hintFor(status: number) {
  if (status === 401) return "Wrong, expired or revoked token.";
  if (status === 403) return "The token is missing a permission, or doesn't cover this team or account.";
  if (status === 429) return "Rate limited. Try again in a minute.";
  return undefined;
}

export const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(t); reject(new DeployError("Cancelled.")); }, { once: true });
  });
