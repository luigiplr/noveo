// The packed CLI harnesses, kept in Cache Storage (importScripts'd by preview-sw.js).
//
// scripts/pack-harness.mjs serves each CLI as immutable parts under /harness/<id>-<version>/<n>,
// listed in /harness/index.json. A CLI is installed on a Linux disk (src/harness/install.ts),
// and every tab's disk slot and every new bake starts without it, so the parts are kept here:
// installing again unpacks from this browser instead of downloading. The guest's download
// reaches them through the page's fetch (src/guestNet.ts), which this worker answers.
//
// Warming (the page's "harness-warm" message, once Linux is up and the page is idle): after the
// disk's boot set, the parts not kept yet are fetched PARALLEL.idle at a time at low priority
// (the shared download code, src/download/core.js), the harnesses the person chose first. Nothing is warmed with Save-Data, on 2G or cellular, and
// only the chosen ones when the browser's storage is getting tight. Parts of versions the site
// no longer lists go.

importScripts("/download-sw.js"); // self.noveoDownload (src/download/core.js, shared with the page)

const HARNESS_CACHE = "harness-v1";
const HARNESS_PART = /^\/harness\/[a-z0-9]+-[^/]+\/\d+$/;
/** Free storage to leave alone before warming harnesses nobody chose: the disk's overlay and snapshots need it. */
const HARNESS_HEADROOM = 2 * 2 ** 30;

/** A packed part this answers: a plain GET. */
self.harnessPart = (request, url) => request.method === "GET" && !request.headers.has("range") && HARNESS_PART.test(url.pathname);

const harnessInflight = new Map(); // absolute URL → Promise<void>, a part being put in the cache

/** Fetches one part into the cache (with the shared download code's retries), or joins the fetch already doing it. */
function keepHarnessPart(url, init) {
  let p = harnessInflight.get(url);
  if (!p) {
    p = (async () => {
      const bytes = await self.noveoDownload.fetchBytes(url, { init });
      const headers = { "content-type": "application/octet-stream", "content-length": String(bytes.length) };
      await (await caches.open(HARNESS_CACHE)).put(url, new Response(bytes, { headers }));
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
const harnessCurrent = new Set(); // { owner, ctl } for each part being warmed
/** Warms the packed harnesses, `first` (ids) before the rest; joins a warm already running. Never throws. */
self.harnessWarm = (first, urgent = false) => {
  // A click can arrive while an idle warm is fetching other CLIs: cancel those parts, don't wait.
  if (urgent) for (const c of harnessCurrent) if (!first.includes(c.owner)) c.ctl.abort();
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
  let stopped = false;
  // The chosen harnesses' parts go first, picked again for each part, since a click can change them.
  const next = () => {
    if (stopped || !order.length) return undefined;
    const preferred = order.findIndex((url) => harnessPriority.has(owners.get(url)));
    return order.splice(preferred < 0 ? 0 : preferred, 1)[0];
  };
  await self.noveoDownload.pool(next, self.noveoDownload.PARALLEL.idle, async (url) => {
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
