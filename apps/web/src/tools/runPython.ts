// run_python: quick scripts and data work in Pyodide (src/media/pythonWork.ts), without Linux.
import type { HostTool } from "./types";
import { appPath, expandPaths, kb, readBytes, writeBytes } from "./projectFiles";

const MAX_FILES = 200;
const MAX_TOTAL = 100 * 2 ** 20;
const DEFAULT_S = 60;
const MAX_S = 300;

export function runPythonTool(changed: (path: string) => void): HostTool {
  return {
    name: "run_python",
    description: `Runs Python 3 (Pyodide) in the tab, without Linux. The working directory holds copies of the files you pass; files the code creates or changes there are written back to the project. Imports of Pyodide's packages (numpy, pandas, matplotlib…) load themselves; packages installs others with micropip (pure-Python only). No shell or subprocess. Timeout ${DEFAULT_S} s by default.`,
    idempotent: false,
    writes: true,
    inputSchema: {
      type: "object",
      properties: {
        code: { type: "string", description: "Python source. A final expression's value is returned." },
        files: { type: "array", items: { type: "string" }, description: "App-relative paths or globs to copy in." },
        packages: { type: "array", items: { type: "string" }, description: "Extra packages for micropip." },
        timeout: { type: "number", description: `Seconds, up to ${MAX_S}.` },
      },
      required: ["code"],
    },
    async execute(input: { code: string; files?: string[]; packages?: string[]; timeout?: number }, { signal }) {
      const paths = await expandPaths(Array.isArray(input.files) ? input.files : []);
      if (paths.length > MAX_FILES) throw new Error(`${paths.length} files; pass at most ${MAX_FILES}.`);
      const files: { path: string; bytes: Uint8Array }[] = [];
      const missing: string[] = [];
      let total = 0;
      for (const path of paths) {
        const bytes = await readBytes(path, MAX_TOTAL - total);
        if (!bytes) { missing.push(path); continue; }
        total += bytes.length;
        files.push({ path, bytes });
      }
      const seconds = Math.min(MAX_S, Math.max(1, Number(input.timeout) || DEFAULT_S));
      const { runPython, PythonStopped } = await import("@/media/python");
      let out;
      try {
        out = await runPython({ code: String(input.code ?? ""), files, packages: Array.isArray(input.packages) ? input.packages.map(String) : [] }, seconds * 1000, signal);
      } catch (e) {
        if (e instanceof PythonStopped) return `${e.message} Python was restarted; nothing was written back.`;
        throw e;
      }

      const wrote: string[] = [];
      for (const f of out.changed) {
        const path = appPath(f.path);
        await writeBytes(path, f.bytes);
        changed(path);
        wrote.push(`${path} (${kb(f.bytes.length)})`);
      }
      const parts: string[] = [];
      if (out.stdout.trim()) parts.push(`stdout:\n${out.stdout.trimEnd()}`);
      if (out.stderr.trim()) parts.push(`stderr:\n${out.stderr.trimEnd()}`);
      if (out.result !== undefined) parts.push(`result: ${out.result.slice(0, 10_000)}`);
      if (out.error) parts.push(`error:\n${out.error.trimEnd()}`);
      if (wrote.length) parts.push(`Wrote ${wrote.join(", ")}`);
      if (out.skipped.length) parts.push(`Not written back (over 50 MB): ${out.skipped.join(", ")}`);
      if (missing.length) parts.push(`Not found: ${missing.join(", ")}`);
      return parts.join("\n\n") || "Done, no output.";
    },
  };
}
