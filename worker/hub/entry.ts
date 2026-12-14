// The hub indexer's Worker (worker/hub/wrangler.jsonc): a Cron Trigger every 30 minutes
// (infra/hub.tf) runs worker/hub/indexer.ts and writes the index to the R2 bucket that
// hub.noveo.dev serves. It answers no requests.
import { runIndexer, type Store } from "./indexer";

type R2Bucket = {
  get(key: string): Promise<{ json<T>(): Promise<T> } | null>;
  put(key: string, value: string, opts?: { httpMetadata?: { contentType?: string; cacheControl?: string } }): Promise<unknown>;
};
// HUB is public (hub.noveo.dev); STATE is private, for the indexer's bookkeeping only.
type Env = { HUB: R2Bucket; STATE: R2Bucket; GITHUB_TOKEN?: string };

function r2Store(bucket: R2Bucket): Store {
  return {
    getJson: async <T,>(key: string) => ((await bucket.get(key))?.json<T>() ?? null) as Promise<T | null>,
    putJson: async (key, value, opts) => {
      await bucket.put(key, JSON.stringify(value), {
        httpMetadata: { contentType: "application/json", cacheControl: opts?.cacheSeconds ? `public, max-age=${opts.cacheSeconds}` : "no-store" },
      });
    },
  };
}

export default {
  async scheduled(_event: unknown, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) {
    ctx.waitUntil(
      // Bound: the runtime's fetch throws "Illegal invocation" when called as a method of another object (deps.fetch).
      runIndexer({ fetch: fetch.bind(globalThis), store: r2Store(env.HUB), state: r2Store(env.STATE), githubToken: env.GITHUB_TOKEN, log: (l) => console.info("[hub]", l) })
        .then((r) => console.info("[hub] indexed", JSON.stringify(r))),
    );
  },
  async fetch() {
    return new Response("Not found", { status: 404 });
  },
};
