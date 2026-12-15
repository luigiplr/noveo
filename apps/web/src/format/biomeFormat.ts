// Formatting with Biome's workspace API, given an initialized @biomejs/wasm-web. Kept free of
// browser imports so scripts/format-options.test.mjs can run the real Wasm in Node; format.ts
// loads it in the page.
import type * as Biome from "@biomejs/wasm-web";
import type { Configuration, Diagnostic, SupportKind } from "@biomejs/wasm-web";
import type { FormatOptions } from "./formatOptions";

/** Why a file wasn't formatted: a syntax error, or the project's biome.json leaves it out. */
export class FormatError extends Error {}

const ROOT = "/";
const REFUSED: Partial<Record<SupportKind, string>> = {
  ignored: "left out by biome.json",
  featureNotEnabled: "formatting is off in biome.json",
  protected: "Biome leaves this file alone",
  fileNotSupported: "not a file Biome formats",
};

// One project per set of options. Biome merges each updateSettings into the last, so new
// options get a fresh workspace rather than a second call.
let project: { ws: Biome.Workspace; projectKey: number; key: string } | null = null;

function open(biome: typeof Biome, options: FormatOptions) {
  const key = JSON.stringify(options);
  if (project?.key === key) return project;
  project?.ws.free();
  project = null;
  const ws = new biome.Workspace();
  const { projectKey } = ws.openProject({ path: ROOT, openUninitialized: true });
  // Biome refuses a value it doesn't know (another version's biome.json): then the plainer
  // options, then its defaults.
  const tries: Configuration[] = [options.config, ...(options.fallback ? [options.fallback] : []), {}];
  for (const configuration of tries) {
    try {
      ws.updateSettings({ projectKey, configuration, workspaceDirectory: ROOT });
      break;
    } catch {
      // the next one
    }
  }
  return (project = { ws, projectKey, key });
}

/** "line N: message" for a syntax error; Biome's span is in UTF-8 bytes. */
function describe(d: Diagnostic, text: string): string {
  const start = d.location.span?.[0];
  if (start === undefined) return d.description;
  const before = new TextDecoder().decode(new TextEncoder().encode(text).subarray(0, start));
  return `line ${before.split("\n").length}: ${d.description}`;
}

/** `text` formatted as `path`'s language (app-relative); throws a FormatError on a syntax error. */
export function formatWith(biome: typeof Biome, path: string, text: string, options: FormatOptions): string {
  const { ws, projectKey } = open(biome, options);
  const support = ws.fileFeatures({ projectKey, path, features: ["format"] }).featuresSupported.format;
  if (support !== "supported") throw new FormatError(REFUSED[support ?? "fileNotSupported"] ?? "not formatted by Biome");
  ws.openFile({ projectKey, path, content: { type: "fromClient", content: text, version: 0 } });
  try {
    return (ws.formatFile({ projectKey, path }) as { code: string }).code;
  } catch (e) {
    const d = ws.pullDiagnostics({ projectKey, path, categories: ["syntax"], maxDiagnostics: 1 }).diagnostics[0];
    throw new FormatError(d ? describe(d, text) : String((e as Error).message ?? e));
  } finally {
    ws.closeFile({ projectKey, path });
  }
}
