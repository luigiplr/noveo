// The packed CLI harnesses, kept in Cache Storage (sw/preview-sw.js routes their parts here).
//
// scripts/pack-harness.mjs packs each CLI as immutable parts under /harness/<id>-<version>/<n>,
// listed in /harness/index.json. The parts live on the asset host (src/assetHost.ts, an R2
// bucket behind the edge cache): this keeps each under its same-origin URL, the one the page and
// the guest ask for, and fetches it from there. A CLI is installed on a Linux disk (src/harness/install.ts),
// and every tab's disk slot and every new bake starts without it, so the parts are kept here:
// installing again unpacks from this browser instead of downloading. The guest's download
// reaches them through the page's fetch (src/guestNet.ts), which this worker answers, cache
// first (Workbox's CacheFirst), joining a warm that is fetching the same part.
//
// Warming (the page's "harness-warm" message, once Linux is up and the page is idle): after the
// disk's boot set, the parts not kept yet are fetched PARALLEL.idle at a time at low priority
// (the shared download code, src/download/core.js), the harnesses the person chose first. Nothing
// is warmed with Save-Data, on 2G or cellular, and only the chosen ones when the browser's storage
// is getting tight. Parts of versions the site no longer lists go. The warm is our own code: no
// Workbox module fetches a list in a priority order that changes as it runs.

import { CacheFirst } from "workbox-strategies";
import { assetUrl } from "../src/assetHost.ts";

const HARNESS_CACHE = "harness-v1";
const HARNESS_PART = /^\/harness\/[a-z0-9]+-[^/]+\/\d+$/;
/** Free storage to leave alone before warming harnesses nobody chose: the disk's overlay and snapshots need it. */
const HARNESS_HEADROOM = 2 * 2 ** 30;

/** A packed part this answers: a plain GET (a Range request goes to the network). */
export const harnessPart = (request, url) => request.method === "GET" && !request.headers.has("range") && HARNESS_PART.test(url.pathname);

function harnessNetworkTooSlow() {
  const c = self.navigator?.connection;
  return !!(c && (c.saveData || c.type === "cellular" || /(^|-)2g$/.test(c.effectiveType ?? "")));
}

async function harnessRoomForAll() {
  try {
    const { quota, usage } = await self.navigator.storage.estimate();
    return quota === undefined || usage === undefined || quota - usage > HARNESS_HEADROOM;
  } catch { return true; }
}

/**
 * The harnesses' half of the Service Worker. `download` is the shared download code
 * (src/download/core.js); `diskWarm` warms the disk's boot set, which comes first; `assets` is
 * the asset host's origin ("" in dev: parts come from this origin). It reads `self`, `caches`
 * and `fetch` as a Service Worker's globals.
 */
export function createHarness({ download, diskWarm, assets = "" }) {
  /** Where a part's bytes come from: the asset host, or this origin in dev. */
  const remote = (url) => new URL(assetUrl(url, assets), self.location.origin).href;

  const harnessInflight = new Map(); // absolute URL → Promise<void>, a part being put in the cache

  /** Fetches one part into the cache (with the shared download code's retries), or joins the fetch already doing it. */
  function keepHarnessPart(url, init) {
    let p = harnessInflight.get(url);
    if (!p) {
      p = (async () => {
        const bytes = await download.fetchBytes(remote(url), { init });
        const headers = { "content-type": "application/octet-stream", "content-length": String(bytes.length) };
        await (await caches.open(HARNESS_CACHE)).put(url, new Response(bytes, { headers }));
      })().finally(() => harnessInflight.delete(url));
      harnessInflight.set(url, p);
    }
    return p;
  }

  /** The copy a warm is putting in the cache right now, once it's there; else undefined. */
  async function warmedCopy(url) {
    const warming = harnessInflight.get(url);
    if (!warming) return undefined;
    try { await warming; return await (await caches.open(HARNESS_CACHE)).match(url); } catch { return undefined; }
  }

  const parts = new CacheFirst({
    cacheName: HARNESS_CACHE,
    plugins: [{
      // Keyed by the same-origin URL alone, as keepHarnessPart keeps them.
      cacheKeyWillBeUsed: async ({ request }) => request.url,
      // Fetched from the asset host. Workbox keeps the copy under the request it was asked for.
      requestWillFetch: async ({ request }) => (assets ? new Request(remote(request.url), { signal: request.signal, credentials: "omit" }) : request),
      // Being warmed right now: wait for that copy instead of downloading it twice.
      cachedResponseWillBeUsed: async ({ cachedResponse, request }) => cachedResponse ?? (await warmedCopy(request.url)),
      // "cors": the asset host's answer (a redirect there too, for an older worker); "basic": dev's own origin.
      cacheWillUpdate: async ({ response }) => (response.status === 200 && (response.type === "basic" || response.type === "cors") ? response : null),
    }],
  });

  let harnessWarming = null;
  let harnessPriority = new Set();
  const harnessCurrent = new Set(); // { owner, ctl } for each part being warmed

  async function runHarnessWarm(first) {
    if (harnessNetworkTooSlow()) return;
    // Linux needs its boot set to start at all: that comes first.
    await diskWarm?.();
    const r = await fetch("/harness/index.json", { cache: "no-cache" });
    if (!r.ok) return; // pnpm dev, or a deploy without packs
    const packs = await r.json();
    if (!packs || typeof packs !== "object") return;
    const partsOf = (id) => Array.from({ length: Number(packs[id].parts) || 0 }, (_, i) => new URL(packs[id].base + i, self.location.origin).href);
    const chosen = first.filter((id) => Object.hasOwn(packs, id));
    const rest = Object.keys(packs).filter((id) => !chosen.includes(id));
    const listed = new Set([...chosen, ...rest].flatMap(partsOf));
    const cache = await caches.open(HARNESS_CACHE);
    for (const req of await cache.keys()) if (!listed.has(req.url)) await cache.delete(req);
    const order = [...chosen.flatMap(partsOf)];
    if (await harnessRoomForAll()) order.push(...rest.flatMap(partsOf));
    const owners = new Map([...chosen, ...rest].flatMap((id) => partsOf(id).map((url) => [url, id])));
    let stopped = false;
    // The chosen harnesses' parts go first, picked again for each part, since a click can change them.
    const next = () => {
      if (stopped || !order.length) return undefined;
      const preferred = order.findIndex((url) => harnessPriority.has(owners.get(url)));
      return order.splice(preferred < 0 ? 0 : preferred, 1)[0];
    };
    await download.pool(next, download.PARALLEL.idle, async (url) => {
      if (harnessNetworkTooSlow()) { stopped = true; return; }
      if (await cache.match(url)) return;
      const c = { owner: owners.get(url), ctl: new AbortController() };
      harnessCurrent.add(c);
      try { await keepHarnessPart(url, { priority: "low", signal: c.ctl.signal }); }
      catch {
        if (!c.ctl.signal.aborted) stopped = true; // offline or gone: try again next visit
        else order.push(url); // a click made room for the chosen ones: this part waits its turn again
      }
      finally { harnessCurrent.delete(c); }
    }, { keepGoing: true });
  }

  return {
    /** Answers a part (see harnessPart): the cache, a warm already fetching it, or the network, kept. */
    harnessPartFetch: (event) => parts.handle({ event, request: event.request }),
    /** Warms the packed harnesses, `first` (ids) before the rest; joins a warm already running. Never throws. */
    harnessWarm(first, urgent = false) {
      // A click can arrive while an idle warm is fetching other CLIs: cancel those parts, don't wait.
      if (urgent) for (const c of harnessCurrent) if (!first.includes(c.owner)) c.ctl.abort();
      harnessPriority = new Set(harnessWarming ? [...first, ...harnessPriority] : first);
      return harnessWarming ??= runHarnessWarm(first).catch(() => {}).finally(() => { harnessWarming = null; });
    },
  };
}
