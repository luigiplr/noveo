// Lab: the preview path alone (Linux, bridge, Service Worker, guest WebSocket), no UI.
import { listenForPreview } from "../src/bridge";
import { bootLinux, bootLog, exec, fetchApp, readFile, startNext, writeFile } from "../src/linux";
const out = document.getElementById("log")!;
const f = document.getElementById("f") as HTMLIFrameElement;
const t0 = performance.now();
const say = (s: string) => { out.textContent += `${((performance.now() - t0) / 1000).toFixed(1)}s ${s}\n`; console.log("[lab]", s); };
const results: Record<string, unknown> = {};
(window as any).lab = { results, frame: f };
try {
  await navigator.serviceWorker.register("/preview-sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  listenForPreview(() => ({ status: 404, headers: {}, body: "" }), (r) =>
    fetchApp(r.path, { method: r.method, headers: r.headers, body: r.body && r.method !== "GET" && r.method !== "HEAD" ? r.body : undefined, redirect: "manual" }));
  navigator.serviceWorker.startMessages();
  await bootLinux((p, d) => say(`${p} ${d ?? ""}`));
  const step = new URLSearchParams(location.search).get("step");
  if (step === "write") { await writeFile("persist.txt", "kept " + Date.now()); await new Promise((r) => setTimeout(r, 1500)); results.done = "ok"; results.wrote = await readFile("persist.txt"); throw "__stop"; }
  if (step === "read") { results.read = await readFile("persist.txt"); results.done = "ok"; throw "__stop"; }
  await writeFile("app/page.jsx", `"use client";\nimport { useState, useEffect } from "react";\nexport default function Page() { const [n, setN] = useState(0); const [h, setH] = useState("no"); useEffect(() => setH("yes"), []); return <main><h1 id="h">hydrated: {h}</h1><button id="b" onClick={() => setN(n + 1)}>clicked {n}</button></main>; }\n`);
  const ms = await startNext();
  say(`next up after ${ms} ms`);
  const tl = performance.now();
  f.src = "/preview";
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const t = f.contentDocument?.querySelector("#h")?.textContent;
    if (t?.includes("yes")) { results.hydratedMs = Math.round(performance.now() - tl); say(`hydrated ${results.hydratedMs} ms after load started`); break; }
  }
  // A live edit: HMR should update the open page without reloading it.
  (f.contentWindow as any).__stay = 1;
  const te = performance.now();
  await writeFile("app/page.jsx", `"use client";\nimport { useState, useEffect } from "react";\nexport default function Page() { const [n, setN] = useState(0); const [h, setH] = useState("no"); useEffect(() => setH("yes"), []); return <main><h1 id="h">edited live: {h}</h1><button id="b" onClick={() => setN(n + 1)}>clicked {n}</button></main>; }\n`);
  for (let i = 0; i < 200; i++) {
    await new Promise((r) => setTimeout(r, 100));
    if (f.contentDocument?.querySelector("#h")?.textContent?.includes("edited live")) {
      results.hmrMs = Math.round(performance.now() - te);
      results.reloaded = (f.contentWindow as any).__stay !== 1;
      say(`HMR: edit visible ${results.hmrMs} ms after the write (page reloaded: ${results.reloaded})`);
      break;
    }
  }
  results.bootLog = bootLog().slice(0, 14).concat(["…"], bootLog().slice(-3));
  // A Tailwind class edit: a new utility must be generated and applied.
  const tt = performance.now();
  await writeFile("app/page.jsx", `"use client";\nexport default function Page() { return <main><h1 id="h" className="bg-emerald-600 text-white p-6">tailwind live</h1></main>; }\n`);
  for (let i = 0; i < 300; i++) {
    await new Promise((r) => setTimeout(r, 100));
    const h = f.contentDocument?.querySelector("#h") as HTMLElement | null;
    if (h?.textContent?.includes("tailwind live") && f.contentWindow!.getComputedStyle(h).backgroundColor !== "rgba(0, 0, 0, 0)") {
      results.tailwindMs = Math.round(performance.now() - tt);
      say(`Tailwind: new utility applied ${results.tailwindMs} ms after the write (${f.contentWindow!.getComputedStyle(h).backgroundColor})`);
      break;
    }
  }
  results.done = results.hydratedMs ? "ok" : "not hydrated";
} catch (e) { if (e !== "__stop") { results.done = "error: " + (e as Error).message; say("ERROR " + (e as Error).stack); } }
