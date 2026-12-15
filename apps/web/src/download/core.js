// How Noveo downloads its big files (the Linux disk's pieces, the packed CLI harnesses): one copy
// of the code for the page and the Service Worker. The page imports it through ./index.ts, and
// sw/preview-sw.js imports it into the Service Worker's bundle (vite-sw.ts). Either way it runs
// as a plain script that defines globalThis.noveoDownload, which its test loads the same way.
// The parallel pool is our own: Workbox has nothing that fetches a list several at a time.
//
// Everything is immutable and served over HTTP/2 or 3 (the site, or its asset host), so several requests on one
// connection fill the link where one at a time leaves it idle between parts. Progress is the
// bytes that have actually arrived, counted as they arrive.
(() => {
  if (globalThis.noveoDownload) return; // loaded twice in one global (a test, say): keep the first

  /** Requests at once: what the page is waiting for, and what's fetched ahead while nothing waits. */
  const PARALLEL = { now: 6, idle: 6 };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /** Reads a response's body into one buffer (of `expected` bytes when given), counting bytes as they arrive. */
  async function readBody(res, expected, onBytes) {
    const reader = res.body.getReader();
    let out = new Uint8Array(expected ?? (Number(res.headers.get("content-length")) || 1 << 20));
    let at = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (at + value.length > out.length) {
        if (expected !== undefined) throw new Error("The download was larger than expected.");
        const bigger = new Uint8Array(Math.max(out.length * 2, at + value.length));
        bigger.set(out.subarray(0, at));
        out = bigger;
      }
      out.set(value, at);
      at += value.length;
      onBytes?.(value.length);
    }
    if (expected !== undefined && at !== expected) throw new Error("The download ended early.");
    return at === out.length ? out : out.subarray(0, at);
  }

  /**
   * A file's bytes from the network, tried again on a dropped connection (before or during the
   * body) or a 5xx/429, after 0.5, 1, 2 and 4 s. Other statuses (a 404: a deploy removed it) fail
   * at once, and so does an abort. `onBytes(n)` hears each chunk; a retry first takes back what
   * the failed attempt counted, so a progress bar never runs past what's really there.
   */
  async function fetchBytes(url, { init, expected, onBytes, tries = 5 } = {}) {
    for (let attempt = 0; ; attempt++) {
      let error, counted = 0;
      try {
        const res = await fetch(url, init);
        if (res.ok && res.body) return await readBody(res, expected, (n) => { counted += n; onBytes?.(n); });
        error = new Error(`${new URL(url, globalThis.location?.href).pathname}: HTTP ${res.status}`);
        if (res.status < 500 && res.status !== 429) throw error;
      } catch (e) {
        if (e === error || init?.signal?.aborted || e?.message === "The download was larger than expected.") throw e;
        error = e;
      }
      if (counted) onBytes?.(-counted);
      if (attempt >= tries - 1) throw error;
      await sleep(500 * 2 ** attempt);
    }
  }

  /**
   * Runs `run(item)` on up to `parallel` items at a time. `next()` hands out the next item, or
   * undefined when there are none for now, so a caller can reorder what's left or stop early.
   * Resolves when every worker is out of items; rejects on the first error unless `keepGoing`.
   */
  async function pool(next, parallel, run, { keepGoing = false } = {}) {
    let failed = null;
    const worker = async () => {
      for (;;) {
        if (failed) return;
        const item = next();
        if (item === undefined) return;
        try { await run(item); } catch (e) { if (!keepGoing) { failed ??= { e }; return; } }
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, parallel) }, worker));
    if (failed) throw failed.e;
  }

  /** `pool` over a list, in order. */
  const each = (items, parallel, run, opts) => {
    let i = 0;
    return pool(() => (i < items.length ? items[i++] : undefined), parallel, run, opts);
  };

  globalThis.noveoDownload = { PARALLEL, fetchBytes, readBody, pool, each };
})();
