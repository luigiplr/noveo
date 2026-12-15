// The project's checks as agent tools: diagnostics (src/diagnostics.ts: TypeScript, oxlint, the
// dev server, the preview's console) and find_unused (knip, src/projectUnused.ts).
import { exec } from "@/linux";
import type { HostTool } from "./types";

export function diagnosticsTool(diagnose: () => Promise<string>): HostTool {
  return {
    name: "diagnostics",
    description: "Lists the project's problems in one go: a TypeScript typecheck (TypeScript 7, native) when there's a tsconfig.json, oxlint on every project, the dev server's compile errors, and the preview's runtime console errors and hydration warnings, each with file:line where known. Reloads the preview to read its console. Both checkers are native and take seconds (the first run installs them once): run it after each meaningful change.",
    idempotent: true,
    inputSchema: { type: "object", properties: {} },
    execute: () => diagnose(),
  };
}

export const findUnusedTool: HostTool = {
  name: "find_unused",
  description: "Lists the files, exports and dependencies nothing in the project uses (knip), with file:line. Dead code slows every install, build and check on this tab's emulated CPU. Slower than diagnostics (the first run installs knip): run it once before you finish a change that removed, moved or replaced code, then clean up what it lists.",
  idempotent: true,
  inputSchema: { type: "object", properties: {} },
  async execute(_input, { signal }) {
    const { unusedCommand, formatUnused } = await import("@/projectUnused");
    const r = await exec(unusedCommand(), 240_000, signal);
    return formatUnused(r.code, r.output);
  },
};
