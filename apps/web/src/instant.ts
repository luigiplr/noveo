// The instant lane. `next dev` in the pod is real but slow (webpack on a Wasm Node),
// so the side panel normally shows this instead: the page bundles the app's own
// files, and the real packages from the pod's node_modules, with esbuild-wasm at
// full browser speed, and runs them as a client-rendered App Router app. A build
// takes milliseconds, not minutes. `next/*` imports get small shims.
import { PAINT_SHIM } from "./previewPaint";
import * as esbuild from "esbuild-wasm";
import wasmURL from "esbuild-wasm/esbuild.wasm?url";
// Tailwind's browser build: the in-tab preview has no PostCSS, so utilities are made in the page.
import tailwindURL from "@tailwindcss/browser?url";
import { builtin, dirname, loaderFor, podResolver, sourceMapsWanted } from "./instantResolve";

export { packagesRead, wantSourceMaps } from "./instantResolve";

export type Source = {
  /** Reads an app-relative path ("app/page.jsx", "node_modules/react/index.js"); null when missing. */
  read(path: string): Promise<string | null>;
  /** App-relative paths of every page.* and layout.* under app/. */
  routeFiles(): Promise<string[]>;
  /** False: node_modules reads are not kept in the shared cache (a source that may be stale, src/early.ts). */
  cachePackages?: boolean;
};

export type BuildResult = { ok: true; js: string; css: string; ms: number; files: number; map?: string } | { ok: false; errors: string; ms: number };

/** A bundler for the instant lane: esbuild here, or Rolldown (src/instantRolldown.ts). */
type Bundler = (src: Source) => Promise<BuildResult>;

const BASE = "/instant";
let ready: Promise<void> | undefined;
export const esbuildReady = () => (ready ??= esbuild.initialize({ wasmURL, worker: true }));

// Rolldown (what Vite 8 bundles with) is opt-in: `localStorage["factory.bundler"] = "rolldown"`.
// esbuild stays the default until someone has run the e2e suite (`pnpm e2e`) on Rolldown.
const rolldownChosen = () => { try { return localStorage.getItem("factory.bundler") === "rolldown"; } catch { return false; } };

export const buildInstant: Bundler = async (src) =>
  rolldownChosen() ? (await import("./instantRolldown")).buildRolldown(src) : buildEsbuild(src);

/** The esbuild plugin that reads the pod: `__entry` is `entry()`, `next/*` the shims, Node built-ins empty. */
export function podPlugin(src: Source, entry: () => Promise<string>, onFile: () => void): esbuild.Plugin {
  const { read, resolve } = podResolver(src);
  return {
    name: "pod-fs",
    setup(b) {
      b.onResolve({ filter: /^__entry$/ }, () => ({ path: "__entry", namespace: "entry" }));
      b.onLoad({ filter: /.*/, namespace: "entry" }, async () => ({ contents: await entry(), loader: "jsx", resolveDir: "" }));
      b.onResolve({ filter: /^next(\/|$)/ }, (a) => ({ path: a.path, namespace: "shim" }));
      b.onLoad({ filter: /.*/, namespace: "shim" }, (a) => ({ contents: shim(a.path), loader: "jsx", resolveDir: "" }));
      // `@import "tailwindcss"` is Tailwind's browser build's job here (see shellHtml).
      b.onResolve({ filter: /^tailwindcss$/ }, (a) => (a.kind === "import-rule" ? { path: "tailwindcss", namespace: "empty-css" } : undefined));
      b.onLoad({ filter: /.*/, namespace: "empty-css" }, () => ({ contents: "", loader: "css" }));
      b.onResolve({ filter: /.*/ }, async (a) => {
        const empty = builtin(a.path);
        if (empty) return { path: empty, namespace: "empty" };
        const dir = a.resolveDir.replace(/^\/+/, "");
        const path = await resolve(a.path.replace(/^node:/, ""), dir);
        if (!path) return { errors: [{ text: `Cannot find "${a.path}" from ${dir || "/"}` }] };
        return { path: "/" + path, namespace: "pod" };
      });
      b.onLoad({ filter: /.*/, namespace: "empty" }, () => ({ contents: "export default {};", loader: "js" }));
      b.onLoad({ filter: /.*/, namespace: "pod" }, async (a) => {
        const p = a.path.slice(1);
        const contents = await read(p);
        onFile();
        const loader = loaderFor(p);
        if (loader === "dataurl") return { contents: new TextEncoder().encode(contents ?? ""), loader };
        return { contents: contents ?? "", loader, resolveDir: "/" + dirname(p) };
      });
    },
  };
}

/** A failed esbuild build's errors as plain text. */
export async function esbuildErrors(e: unknown) {
  const failure = e as esbuild.BuildFailure;
  return failure.errors ? (await esbuild.formatMessages(failure.errors, { kind: "error", color: false })).join("\n") : String(e);
}

const buildEsbuild: Bundler = async (src) => {
  const t0 = performance.now();
  await esbuildReady();
  let files = 0;
  try {
    const r = await esbuild.build({
      entryPoints: ["__entry"],
      bundle: true,
      write: false,
      format: "esm",
      outdir: "/out",
      jsx: "automatic",
      target: "es2022",
      define: { "process.env.NODE_ENV": '"development"', "process.env": "{}" },
      ...(sourceMapsWanted() ? { sourcemap: "linked" as const, sourcesContent: false } : {}),
      logLevel: "silent",
      plugins: [podPlugin(src, () => entrySource(src), () => files++)],
    });
    // The bundle is served as __bundle.js (factory.ts), its map beside it.
    const js = (r.outputFiles.find((f) => f.path.endsWith(".js"))?.text ?? "").replace(/\/\/# sourceMappingURL=\S+\s*$/, "//# sourceMappingURL=__bundle.js.map\n");
    const css = r.outputFiles.find((f) => f.path.endsWith(".css"))?.text ?? "";
    const map = r.outputFiles.find((f) => f.path.endsWith(".js.map"))?.text;
    return { ok: true, js, css, files, ms: Math.round(performance.now() - t0), ...(map ? { map } : {}) };
  } catch (e) {
    return { ok: false, errors: await esbuildErrors(e), ms: Math.round(performance.now() - t0) };
  }
};

// --- the generated entry: a tiny App Router ---------------------------------------
export async function entrySource(src: Source) {
  const all = (await src.routeFiles()).filter((f) => /^app\/(.*\/)?(page|layout)\.(jsx|js|tsx|ts)$/.test(f)).sort();
  const layouts = new Map(all.filter((f) => /\/layout\.\w+$/.test(f)).map((f) => [dirname(f), f]));
  const pages = all.filter((f) => /\/page\.\w+$/.test(f));
  const imports: string[] = [];
  const routes: string[] = [];
  const id = new Map<string, string>();
  const ref = (f: string) => {
    if (!id.has(f)) {
      const v = `M${id.size}`;
      id.set(f, v);
      imports.push(`import * as ${v} from ${JSON.stringify("./" + f)};`);
    }
    return id.get(f)!;
  };
  for (const page of pages) {
    const dir = dirname(page);
    const segs = dir.split("/").slice(1).filter((s) => !/^\(.*\)$/.test(s));
    const chain: string[] = [];
    let d = "";
    for (const part of dir.split("/")) {
      d = d ? `${d}/${part}` : part;
      if (layouts.has(d)) chain.push(ref(layouts.get(d)!));
    }
    routes.push(`{ segs: ${JSON.stringify(segs)}, page: ${ref(page)}, layouts: [${chain.join(", ")}] }`);
  }
  const root = layouts.get("app") ? ref(layouts.get("app")!) : "null";
  return `${imports.join("\n")}
import { createElement as h, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { __subscribe, __path } from "next/navigation";
const routes = [${routes.join(",\n")}];
const root = ${root};
const thenable = (v) => Object.assign(Promise.resolve(v), v);
function match(path) {
  const parts = path.split("/").filter(Boolean);
  for (const r of routes) {
    const params = {};
    let i = 0, ok = true;
    for (const s of r.segs) {
      if (/^\\[\\.\\.\\..+\\]$/.test(s)) { params[s.slice(4, -1)] = parts.slice(i); i = parts.length; break; }
      if (i >= parts.length) { ok = false; break; }
      if (/^\\[.+\\]$/.test(s)) params[s.slice(1, -1)] = decodeURIComponent(parts[i]);
      else if (s !== parts[i]) { ok = false; break; }
      i++;
    }
    if (ok && i === parts.length) return { r, params };
  }
  return null;
}
function App() {
  const [path, setPath] = useState(__path());
  useEffect(() => __subscribe(setPath), []);
  const m = match(path);
  const search = thenable(Object.fromEntries(new URLSearchParams(location.search)));
  if (!m) {
    const nf = h("main", { style: { padding: 40, fontFamily: "system-ui" } }, h("h1", null, "404"), h("p", null, "No page for " + path));
    return root ? h(root.default, null, nf) : nf;
  }
  let el = h(m.r.page.default, { params: thenable(m.params), searchParams: search });
  for (const L of [...m.r.layouts].reverse()) el = h(L.default, { params: thenable(m.params) }, el);
  return el;
}
const title = root && root.metadata && root.metadata.title;
if (title) document.title = typeof title === "string" ? title : title.default || "";
createRoot(document).render(h(App));
`;
}

// --- next/* shims ------------------------------------------------------------------
export function shim(spec: string) {
  switch (spec) {
    case "next/navigation":
      return `
const BASE = ${JSON.stringify(BASE)};
const subs = new Set();
export const __path = () => location.pathname.slice(BASE.length) || "/";
export const __subscribe = (fn) => { const f = () => fn(__path()); subs.add(f); addEventListener("popstate", f); return () => { subs.delete(f); removeEventListener("popstate", f); }; };
const go = (href, replace) => {
  if (/^[a-z]+:/i.test(href)) { location.href = href; return; }
  const url = href.startsWith("/") ? BASE + href : href;
  history[replace ? "replaceState" : "pushState"]({}, "", url);
  subs.forEach((f) => f());
  scrollTo(0, 0);
};
export const __go = go;
const router = { push: (h) => go(h, false), replace: (h) => go(h, true), back: () => history.back(), forward: () => history.forward(), refresh: () => {}, prefetch: () => {} };
export function useRouter() { return router; }
export function usePathname() { const { useState, useEffect } = require_react(); const [p, s] = useState(__path()); useEffect(() => __subscribe(s), []); return p; }
export function useSearchParams() { return new URLSearchParams(location.search); }
export function useParams() { return {}; }
export function notFound() { throw new Error("notFound() was called"); }
export function redirect(h) { go(h, true); }
import * as React from "react";
function require_react() { return React; }
`;
    case "next/link":
      return `
import { createElement } from "react";
import { __go } from "next/navigation";
export default function Link({ href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest }) {
  const to = typeof href === "string" ? href : (href && href.pathname) || "/";
  const local = to.startsWith("/");
  return createElement("a", { ...rest, href: local ? ${JSON.stringify(BASE)} + to : to, onClick: (e) => {
    rest.onClick && rest.onClick(e);
    if (!local || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault(); __go(to, !!replace);
  } }, children);
}
`;
    case "next/image":
      return `
import { createElement } from "react";
export default function Image({ src, alt, width, height, fill, priority, quality, placeholder, blurDataURL, loader, unoptimized, style, ...rest }) {
  const s = typeof src === "object" && src ? src.src : src;
  return createElement("img", { ...rest, src: s, alt, width, height, style: fill ? { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", ...style } : style });
}
`;
    case "next/head":
      return `export default function Head() { return null; }`;
    case "next/script":
      return `export default function Script() { return null; }`;
    case "next/dynamic":
      return `import { lazy, Suspense, createElement } from "react";
export default function dynamic(load, opts = {}) { const C = lazy(async () => { const m = await load(); return { default: m.default || m }; }); return (p) => createElement(Suspense, { fallback: opts.loading ? createElement(opts.loading) : null }, createElement(C, p)); }`;
    default:
      if (spec.startsWith("next/font")) return `const font = () => ({ className: "", style: {}, variable: "" }); export default new Proxy(font, { get: () => font }); export const Inter = font, Geist = font, Geist_Mono = font, Roboto = font;`;
      return `export default {};`;
  }
}

// --- the document the side panel loads ----------------------------------------------
export function shellHtml(build: BuildResult | undefined, version: number) {
  const report = `<script>
const send = (kind, message) => parent.postMessage({ type: "instant-error", kind, message: String(message).slice(0, 2000) }, "*");
addEventListener("error", (e) => send("error", (e.error && e.error.stack) || e.message));
addEventListener("unhandledrejection", (e) => send("unhandledrejection", (e.reason && e.reason.stack) || e.reason));
const ce = console.error; console.error = (...a) => { send("console.error", a.map(String).join(" ")); ce.apply(console, a); };
</script>`;
  if (!build) return `<!doctype html><html><body style="font-family:system-ui;display:grid;place-content:center;height:100vh;color:#888">Building…</body></html>`;
  if (!build.ok)
    return `<!doctype html><html><head><meta charset="utf-8"><title>Build error</title></head><body style="margin:0;background:#1a1010;color:#ffb4ab;font:13px/1.5 ui-monospace,Menlo,monospace"><div style="padding:24px"><div style="color:#fff;font:600 15px system-ui;margin-bottom:12px">Build failed</div><pre style="white-space:pre-wrap">${escapeHtml(build.errors)}</pre></div></body></html>`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${PAINT_SHIM}${report}<script src="${tailwindURL}"></script></head><body><script type="module">
const css = document.createElement("style"); css.id = "__instant_css"; css.type = "text/tailwindcss"; css.textContent = '@import "tailwindcss";\\n' + ${JSON.stringify(build.css).replace(/</g, "\\u003c")};
const keep = () => { if (!document.getElementById("__instant_css")) document.head.appendChild(css); };
keep(); new MutationObserver(keep).observe(document.documentElement, { childList: true, subtree: true });
import(${JSON.stringify(`${BASE}/__bundle.js?v=${version}`)});
</script></body></html>`;
}

const escapeHtml = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
