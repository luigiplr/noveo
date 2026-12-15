// The instant lane on Rolldown, the bundler Vite 8 uses, so the preview bundles as the real dev
// server does and could run Rollup/Vite-style plugins. Opt-in (src/instant.ts, `factory.bundler`)
// and loaded only then: @rolldown/browser fetches its 13 MB Wasm on import and starts a pool of
// Workers on shared memory, which the app's cross-origin isolation (COOP/COEP) allows.
//
// It resolves exactly as the esbuild lane does (src/instantResolve.ts) and builds the same entry and
// next/* shims. CSS is the one gap: Rolldown removed its CSS bundling (rolldown/rolldown#4271) and
// leaves CSS to Vite's own plugins, so each imported stylesheet goes through esbuild's CSS bundler
// here, which inlines its `@import`s and url()s and scopes `.module.css` class names. A stylesheet
// two files both `@import` is then emitted twice, which is harmless for a preview.
import { rolldown, type Plugin } from "@rolldown/browser";
import * as esbuild from "esbuild-wasm";
import { entrySource, esbuildErrors, esbuildReady, podPlugin, shim, type BuildResult, type Source } from "./instant";
import { builtin, dirname, isShim, loaderFor, podResolver, sourceMapsWanted } from "./instantResolve";

const ENTRY = "\0entry";
const SHIM = "\0shim:";
const EMPTY = "\0empty:";

/** A pod file's directory, app-relative; virtual modules (the entry, the shims) sit at the app's root. */
const dirOf = (id: string | undefined) => (!id || id.startsWith("\0") ? "" : dirname(id.replace(/^\/+/, "")));

/** One stylesheet through esbuild: its CSS, and for a CSS module the JS that exports its class names. */
async function stylesheet(src: Source, path: string, onFile: () => void) {
  await esbuildReady();
  const id = JSON.stringify("/" + path);
  const entry = path.endsWith(".module.css") ? `export { default } from ${id};\nexport * from ${id};` : `import ${id};`;
  try {
    const r = await esbuild.build({ entryPoints: ["__entry"], bundle: true, write: false, format: "esm", outdir: "/out", target: "es2022", logLevel: "silent", plugins: [podPlugin(src, async () => entry, onFile)] });
    return { js: r.outputFiles.find((f) => f.path.endsWith(".js"))?.text ?? "", css: r.outputFiles.find((f) => f.path.endsWith(".css"))?.text ?? "" };
  } catch (e) {
    throw new Error(await esbuildErrors(e), { cause: e });
  }
}

export async function buildRolldown(src: Source): Promise<BuildResult> {
  const t0 = performance.now();
  const { read, resolve } = podResolver(src);
  const css = new Map<string, string>(); // module id → its stylesheet, put in import order below
  let files = 0;
  const onFile = () => { files++; };

  const plugin: Plugin = {
    name: "pod-fs",
    async resolveId(spec, importer) {
      if (spec === "__entry" && !importer) return ENTRY;
      if (isShim(spec)) return SHIM + spec;
      const empty = builtin(spec);
      if (empty) return EMPTY + empty;
      const dir = dirOf(importer);
      const path = await resolve(spec.replace(/^node:/, ""), dir);
      if (!path) this.error(`Cannot find "${spec}" from ${dir || "/"}`);
      return "/" + path;
    },
    async load(id) {
      if (id === ENTRY) return { code: await entrySource(src), moduleType: "jsx" };
      if (id.startsWith(SHIM)) return { code: shim(id.slice(SHIM.length)), moduleType: "jsx" };
      if (id.startsWith(EMPTY)) return { code: "export default {};", moduleType: "js" };
      const p = id.slice(1);
      const loader = loaderFor(p);
      if (loader === "css" || loader === "local-css") {
        const out = await stylesheet(src, p, onFile);
        css.set(id, out.css);
        // Kept even with nothing to export, so its place in the import order is known.
        return { code: loader === "local-css" ? out.js : "", moduleType: "js", moduleSideEffects: "no-treeshake" };
      }
      const contents = await read(p);
      files++;
      return { code: contents ?? "", moduleType: loader };
    },
  };

  try {
    const bundle = await rolldown({
      input: "__entry",
      cwd: "/",
      platform: "browser",
      tsconfig: false,
      transform: { jsx: "react-jsx", target: "es2022", define: { "process.env.NODE_ENV": '"development"', "process.env": "{}" } },
      logLevel: "silent",
      plugins: [plugin],
    });
    try {
      const out = await bundle.generate({ format: "es", codeSplitting: false, sourcemap: sourceMapsWanted(), sourcemapExcludeSources: true });
      const chunk = out.output.find((o) => o.type === "chunk");
      // The bundle is served as __bundle.js (factory.ts), its map beside it.
      const map = chunk?.map ? chunk.map.toString() : undefined;
      const js = (chunk?.code ?? "").replace(/\/\/# sourceMappingURL=\S+\s*$/, "") + (map ? "\n//# sourceMappingURL=__bundle.js.map\n" : "");
      const order = [...(chunk?.moduleIds ?? []).filter((m) => css.has(m)), ...css.keys()];
      const sheet = [...new Set(order)].map((m) => css.get(m)).join("\n");
      return { ok: true, js, css: sheet, files, ms: Math.round(performance.now() - t0), ...(map ? { map } : {}) };
    } finally {
      await bundle.close();
    }
  } catch (e) {
    return { ok: false, errors: e instanceof Error ? e.message : String(e), ms: Math.round(performance.now() - t0) };
  }
}
