// Workers for Platforms through Cloudflare's API: a site with server code is its own Worker
// in our dispatch namespace, with its static assets. The same three steps as a deploy to
// someone's own account (src/deploy/cloudflare.ts), against the namespace's endpoints, with
// our token (SITES_API_TOKEN), from the Worker.
import type { SitesEnv } from "./bindings";

const API = "https://api.cloudflare.com/client/v4";

type Envelope<T> = { success: boolean; result: T; errors?: { message?: string }[] };

async function call<T>(env: SitesEnv, path: string, init: RequestInit & { token?: string } = {}): Promise<T> {
  const { token, ...rest } = init;
  // The caller's headers go on top; HeadersInit may be a Headers or pairs, which don't spread.
  const headers = new Headers({ authorization: `Bearer ${token ?? env.SITES_API_TOKEN}` });
  new Headers(rest.headers).forEach((value, name) => headers.set(name, value));
  const r = await fetch(`${API}${path}`, { ...rest, headers });
  const body = (await r.json().catch(() => null)) as Envelope<T> | null;
  if (!r.ok || !body?.success) throw new Error(`Cloudflare answered ${r.status}: ${body?.errors?.map((e) => e.message).join("; ") || "no detail"}`);
  return body.result;
}

const scriptPath = (env: SitesEnv, script: string) => `/accounts/${env.CF_ACCOUNT_ID}/workers/dispatch/namespaces/${env.SITES_NAMESPACE}/scripts/${script}`;

/** Step 1: the assets' manifest. Cloudflare answers with the hashes it doesn't have yet, in buckets. */
export function assetSession(env: SitesEnv, script: string, manifest: Record<string, { hash: string; size: number }>) {
  return call<{ jwt?: string; buckets?: string[][] }>(env, `${scriptPath(env, script)}/assets-upload-session`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ manifest }),
  });
}

/** Step 2: one bucket of files (base64), with the session's token. The last one returns the completion token. */
export async function uploadBucket(env: SitesEnv, sessionJwt: string, files: Record<string, { base64: string; type: string }>) {
  const form = new FormData();
  for (const [hash, f] of Object.entries(files)) form.append(hash, new File([f.base64], hash, { type: f.type || "application/octet-stream" }));
  const r = await call<{ jwt?: string } | null>(env, `/accounts/${env.CF_ACCOUNT_ID}/workers/assets/upload?base64=true`, { method: "POST", body: form, token: sessionJwt });
  return r?.jwt;
}

export type ScriptModule = { name: string; type: string; base64: string };

/** Step 3: the Worker itself, bound to its assets and the project's variables. */
export function putScript(env: SitesEnv, script: string, opts: {
  main: string;
  modules: ScriptModule[];
  completionJwt: string;
  compatibilityDate: string;
  compatibilityFlags: string[];
  assetsConfig: Record<string, unknown>;
  vars: Record<string, string>;
  secrets: Record<string, string>;
  tags: string[];
}) {
  const metadata = {
    main_module: opts.main,
    compatibility_date: opts.compatibilityDate,
    compatibility_flags: opts.compatibilityFlags,
    assets: { jwt: opts.completionJwt, config: opts.assetsConfig },
    bindings: [
      { type: "assets", name: "ASSETS" },
      ...Object.entries(opts.vars).map(([name, text]) => ({ type: "plain_text", name, text })),
      ...Object.entries(opts.secrets).map(([name, text]) => ({ type: "secret_text", name, text })),
    ],
    tags: opts.tags,
    observability: { enabled: false },
  };
  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
  for (const m of opts.modules) {
    const bytes = Uint8Array.from(atob(m.base64), (c) => c.charCodeAt(0));
    form.append(m.name, new File([bytes], m.name, { type: m.type }));
  }
  return call<{ etag?: string }>(env, scriptPath(env, script), { method: "PUT", body: form });
}

export async function deleteScript(env: SitesEnv, script: string) {
  await call(env, `${scriptPath(env, script)}?force=true`, { method: "DELETE" }).catch(() => null);
}
