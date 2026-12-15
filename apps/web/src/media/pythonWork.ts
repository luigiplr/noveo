// Python in a Web Worker with Pyodide (python.worker.ts). The runtime (its .mjs, .wasm, the
// standard library and the package lock) is Vite assets on our own origin. Pyodide's own
// packages (numpy, pandas, micropip…) aren't in its npm release, so they come from its package
// index on jsDelivr, and micropip installs pure-Python wheels from PyPI: those are the only
// third-party fetches, and only when code imports or asks for a package.
import asmUrl from "pyodide/pyodide.asm.mjs?url";
import wasmUrl from "pyodide/pyodide.asm.wasm?url";
import stdlibUrl from "pyodide/python_stdlib.zip?url";
import lockUrl from "pyodide/pyodide-lock.json?url";
import type { loadPyodide as LoadPyodide, PyodideAPI } from "pyodide";

type Config = NonNullable<Parameters<typeof LoadPyodide>[0]>;

const VERSION = "314.0.8";
const CDN = `https://cdn.jsdelivr.net/pyodide/v${VERSION}/full/`;
const APP = "/home/pyodide/app";
const MAX_OUTPUT = 100_000;
const MAX_BACK = 50 * 2 ** 20;

type PyFile = { path: string; bytes: Uint8Array };
export type PyRequest = { code: string; files: PyFile[]; packages: string[] };
export type PyResult = { stdout: string; stderr: string; result?: string; error?: string; changed: PyFile[]; skipped: string[] };

// Pyodide fetches its .wasm from `indexURL + "pyodide.asm.wasm"`, a name Vite's hashed asset
// doesn't have. This worker is Pyodide's alone, so its fetch maps that one URL to the asset.
const INDEX = new URL("/pyodide-index/", self.location.origin).href;
const realFetch = self.fetch.bind(self);
self.fetch = (input, init) => realFetch(input === `${INDEX}pyodide.asm.wasm` ? wasmUrl : input, init);

type Fs = {
  mkdirTree(path: string): void;
  writeFile(path: string, data: Uint8Array): void;
  readFile(path: string): Uint8Array;
  readdir(path: string): string[];
  stat(path: string): { mode: number };
  isDir(mode: number): boolean;
  chdir(path: string): void;
};

let pyodide: Promise<PyodideAPI> | undefined;
const out = { stdout: "", stderr: "" };
const append = (k: "stdout" | "stderr") => (s: string) => {
  if (out[k].length < MAX_OUTPUT) out[k] += s + "\n";
};

function load() {
  return (pyodide ??= (async () => {
    const [{ loadPyodide }, asm] = await Promise.all([import("pyodide"), import(/* @vite-ignore */ asmUrl) as Promise<{ default: Config["createPyodideModule"] }>]);
    const py = await loadPyodide({ indexURL: INDEX, stdLibURL: stdlibUrl, lockFileURL: lockUrl, packageBaseUrl: CDN, createPyodideModule: asm.default, stdout: append("stdout"), stderr: append("stderr"), stdin: () => null });
    py.setStdout({ batched: append("stdout") });
    py.setStderr({ batched: append("stderr") });
    return py;
  })());
}

/** Every file under `dir`, app-relative, skipping __pycache__. */
function walk(fs: Fs, dir: string, rel = ""): string[] {
  const files: string[] = [];
  for (const name of fs.readdir(dir)) {
    if (name === "." || name === ".." || name === "__pycache__") continue;
    const full = `${dir}/${name}`;
    const path = rel ? `${rel}/${name}` : name;
    if (fs.isDir(fs.stat(full).mode)) files.push(...walk(fs, full, path));
    else files.push(path);
  }
  return files;
}

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

export async function runPython(req: PyRequest): Promise<PyResult> {
  const py = await load();
  const fs = py.FS as unknown as Fs;
  out.stdout = "";
  out.stderr = "";
  // A clean copy of the files this run asked for, each time.
  py.runPython(`import shutil; shutil.rmtree(${JSON.stringify(APP)}, ignore_errors=True)`);
  fs.mkdirTree(APP);
  const before = new Map<string, Uint8Array>();
  for (const f of req.files) {
    const full = `${APP}/${f.path}`;
    fs.mkdirTree(full.slice(0, full.lastIndexOf("/")));
    fs.writeFile(full, f.bytes);
    before.set(f.path, f.bytes);
  }
  fs.chdir(APP);

  let result: string | undefined;
  let error: string | undefined;
  try {
    await py.loadPackagesFromImports(req.code, { messageCallback: () => {}, errorCallback: append("stderr") });
    const wanted = req.packages.filter((p) => p.trim());
    if (wanted.length) {
      await py.loadPackage("micropip", { messageCallback: () => {} });
      // micropip takes Pyodide's own builds first, then pure-Python wheels from PyPI.
      const micropip = py.pyimport("micropip") as { install(p: string[]): Promise<void>; destroy(): void };
      try { await micropip.install(wanted); } finally { micropip.destroy(); }
    }
    const ns = py.globals.get("dict")() as { destroy(): void };
    try {
      const value: unknown = await py.runPythonAsync(req.code, { globals: ns as never, filename: "<run_python>" });
      if (value !== undefined) result = String(value);
      (value as { destroy?: () => void } | undefined)?.destroy?.();
    } finally {
      ns.destroy();
    }
  } catch (e) {
    error = String((e as Error).message ?? e);
  }

  const changed: PyFile[] = [];
  const skipped: string[] = [];
  let total = 0;
  for (const path of walk(fs, APP)) {
    const bytes = fs.readFile(`${APP}/${path}`);
    const old = before.get(path);
    if (old && same(old, bytes)) continue;
    if (total + bytes.length > MAX_BACK) { skipped.push(path); continue; }
    total += bytes.length;
    changed.push({ path, bytes });
  }
  return { stdout: out.stdout, stderr: out.stderr, result, error, changed, skipped };
}
