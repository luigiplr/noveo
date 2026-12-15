// The few Workers runtime shapes the hosting code uses (this repo doesn't load
// @cloudflare/workers-types; these are the parts of D1, KV and R2 we call).

export type D1 = {
  prepare(sql: string): { bind(...values: unknown[]): D1Statement } & D1Statement;
};
type D1Statement = {
  first<T = Record<string, unknown>>(): Promise<T | null>;
  // oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- D1's own signature: callers name the row type
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
};

export type KV = {
  get(key: string, opts: { type: "json"; cacheTtl?: number }): Promise<unknown>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
};

type R2Object = { body: ReadableStream; size: number; httpEtag: string; writeHttpMetadata?(h: Headers): void };
export type R2 = {
  head(key: string): Promise<{ size: number } | null>;
  get(key: string): Promise<(R2Object & { json<T>(): Promise<T> }) | null>;
  put(key: string, value: ArrayBuffer | string | ReadableStream, opts?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
  /** Up to `limit` (1000 at most) keys after `startAfter`, in key order; with a delimiter, the "folders" in `delimitedPrefixes`. */
  list(opts: { prefix?: string; delimiter?: string; startAfter?: string; cursor?: string; limit?: number }): Promise<{
    objects: { key: string; uploaded: Date }[];
    delimitedPrefixes: string[];
    truncated: boolean;
    cursor?: string;
  }>;
};

/** Workers for Platforms: a site's Worker, by script name. */
export type Dispatcher = {
  get(name: string, args?: Record<string, unknown>, opts?: { limits?: { cpuMs?: number; subRequests?: number } }): { fetch(request: Request): Promise<Response> };
};

export type SitesEnv = {
  SITES_KV?: KV;
  SITES_BUCKET?: R2;
  /** "noveo.site". */
  SITES_DOMAIN?: string;
  /** The dispatch namespace (infra/hosting.tf) and an API token that can edit it (a secret). */
  SITES_NAMESPACE?: string;
  CF_ACCOUNT_ID?: string;
  SITES_API_TOKEN?: string;
  /** "1" in .dev.vars: hosting without Pro, for local testing before billing exists. */
  HOSTING_FOR_ALL?: string;
  /** Sites one account may have (default 10). */
  SITES_PER_USER?: string;
};
