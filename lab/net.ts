// Lab: fetch an API with no CORS headers, through netFetch's fallback (the extension or the paired Relay); stream a body.
import { netFetch, relayAvailable } from "../src/net";
const r: Record<string, unknown> = {};
(window as any).net = r;
try {
  r.relay = await relayAvailable();
  const t0 = performance.now();
  // example.com sends no Access-Control-Allow-Origin: a browser fetch is blocked.
  r.browserFetch = await fetch("https://example.com/").then(() => "ok", (e) => "blocked: " + e.message);
  const res = await netFetch("https://example.com/");
  r.tunnel = `${res.status} ${(await res.text()).match(/<title>([^<]*)/)?.[1]} in ${Math.round(performance.now() - t0)} ms`;
  // Streaming: a chunked response read as a stream.
  const s = await netFetch("https://httpbin.org/stream/5");
  const reader = s.body!.getReader(); let chunks = 0;
  for (;;) { const { done } = await reader.read(); if (done) break; chunks++; }
  r.stream = `${s.status}, ${chunks} chunks`;
  r.done = "ok";
} catch (e) { r.done = "error: " + (e as Error).message; }
document.getElementById("o")!.textContent = JSON.stringify(r, null, 2);
