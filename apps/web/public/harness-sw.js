// The packed CLI harnesses, kept in Cache Storage (importScripts'd by preview-sw.js).
//
// scripts/pack-harness.mjs serves each CLI as immutable parts under /harness/<id>-<version>/<n>,
// listed in /harness/index.json. A CLI is installed on a Linux disk (src/harness/install.ts),
// and every tab's disk slot and every new bake starts without it, so the parts are kept here:
// installing again unpacks from this browser instead of downloading. The guest's download
// reaches them through the page's fetch (src/guestNet.ts), which this worker answers.
//
// Warming (the page's "harness-warm" message, once Linux is up and the page is idle): after the
// disk's boot set, the parts not kept yet are fetched one at a time at low priority, the
// harnesses the person chose first. Nothing is warmed with Save-Data, on 2G or cellular, and
// only the chosen ones when the browser's storage is getting tight. Parts of versions the site
// no longer lists go.

const HARNESS_CACHE = "harness-v1";
const HARNESS_PART = /^\/harness\/[a-z0-9]+-[^/]+\/\d+$/;
/** Free storage to leave alone before warming harnesses nobody chose: the disk's overlay and snapshots need it. */
const HARNESS_HEADROOM = 2 * 2 ** 30;

/** A packed part this answers: a plain GET. */
self.harnessPart = (request, url) => request.method === "GET" && !request.headers.has("range") && HARNESS_PART.test(url.pathname);

const harnessInflight = new Map(); // absolute URL → Promise<void>, a part being put in the cache

/** Fetches one part into the cache, or joins the fetch already doing it. */
function keepHarnessPart(url, init) {
  let p = harnessInflight.get(url);
  if (!p) {
    p = (async () => {
      const res = await fetch(url, init);
      if (res.status !== 200 || res.type !== "basic") throw new Error(`HTTP ${res.status}`);
      await (await caches.open(HARNESS_CACHE)).put(url, res);
    })().finally(() => harnessInflight.delete(url));
    harnessInflight.set(url, p);
  }
  return p;
}

self.harnessPartFetch = async function harnessPartFetch(event) {
  const cache = await caches.open(HARNESS_CACHE);
  const key = new URL(event.request.url).href;
  const hit = await cache.match(key);
  if (hit) return hit;
  // Being warmed right now: wait for that copy instead of downloading it twice.
  const warming = harnessInflight.get(key);
  if (warming) {
    try { await warming; const kept = await cache.match(key); if (kept) return kept; } catch {}
  }
  const res = await fetch(event.request);
  if (res.status === 200 && res.type === "basic") event.waitUntil(cache.put(key, res.clone()).catch(() => {}));
  return res;
};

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

let harnessWarming = null;
let harnessPriority = new Set();
let harnessCurrent = null;
/** Warms the packed harnesses, `first` (ids) before the rest; joins a warm already running. Never throws. */
self.harnessWarm = (first, urgent = false) => {
  // A click can arrive while an idle warm is fetching another CLI: cancel that part, don't wait.
  if (urgent && harnessCurrent && !first.includes(harnessCurrent.owner)) harnessCurrent.ctl.abort();
  harnessPriority = new Set(harnessWarming ? [...first, ...harnessPriority] : first);
  return harnessWarming ??= runHarnessWarm(first).catch(() => {}).finally(() => { harnessWarming = null; });
};

async function runHarnessWarm(first) {
  if (harnessNetworkTooSlow()) return;
  // Linux needs its boot set to start at all: that comes first.
  await self.diskWarm?.();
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
  while (order.length) {
    const preferred = order.findIndex((url) => harnessPriority.has(owners.get(url)));
    const [url] = order.splice(preferred < 0 ? 0 : preferred, 1);
    if (harnessNetworkTooSlow()) return;
    if (await cache.match(url)) continue;
    const ctl = new AbortController();
    harnessCurrent = { owner: owners.get(url), ctl };
    try { await keepHarnessPart(url, { priority: "low", signal: ctl.signal }); }
    catch { if (!ctl.signal.aborted) return; } // offline or gone: try again next visit; a click skips this part
    finally { if (harnessCurrent?.ctl === ctl) harnessCurrent = null; }
  }
}
