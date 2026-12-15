// Loads the Service Worker's modules (sw/) in Node for their tests. Import it before them:
// Workbox leaves its dev-only checks and logging out in production, and checks for FetchEvent.
process.env.NODE_ENV = "production";
globalThis.FetchEvent ??= function FetchEvent() {}; // nothing in a test is one

/**
 * `res` as a same-origin network answer (type "basic"), clones included: Workbox checks the
 * clone it caches, and Node's Responses are type "default".
 */
export function basic(res) {
  const clone = res.clone.bind(res);
  return Object.defineProperties(res, { type: { value: "basic" }, clone: { value: () => basic(clone()) } });
}

/** Sets the Service Worker globals the code under test reads (`self`, `caches`, `fetch`); Workbox opens caches through `self.caches`. */
export function swGlobals({ self, caches, fetch }) {
  self.caches ??= caches;
  globalThis.self = self;
  globalThis.caches = caches;
  if (fetch) globalThis.fetch = fetch;
}
