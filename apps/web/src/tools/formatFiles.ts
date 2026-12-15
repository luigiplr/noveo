// format_files: Biome's formatter in the tab (src/format/format.ts), with the project's
// biome.json or Prettier options, so formatting needs no install in Linux.
import type { HostTool } from "./types";
import { readFile, writeFile } from "@/linux";
import { FORMATTABLE, formatCode, projectFormatOptions } from "@/format/format";
import { FormatError } from "@/format/biomeFormat";

const MAX_FILES = 100;

export function formatFilesTool(changed: (path: string) => void): HostTool {
  return {
    name: "format_files",
    description: "Formats JS/TS/JSX/TSX/JSON/CSS files in place with Biome, following the project's biome.json or .prettierrc (indent, width, quotes, semicolons). No install needed.",
    idempotent: false,
    writes: true,
    inputSchema: {
      type: "object",
      properties: { paths: { type: "array", items: { type: "string" }, description: "App-relative file paths." } },
      required: ["paths"],
    },
    async execute({ paths }: { paths: string[] }) {
      const list = [...new Set((Array.isArray(paths) ? paths : [paths]).map((p) => String(p).replace(/^\.?\//, "")))].slice(0, MAX_FILES);
      const options = await projectFormatOptions();
      const lines: string[] = [];
      for (const path of list) {
        if (!FORMATTABLE.test(path)) { lines.push(`${path}: skipped, not JS/TS/JSON/CSS`); continue; }
        const text = await readFile(path);
        if (text === null) { lines.push(`${path}: not found`); continue; }
        try {
          const formatted = await formatCode(path, text, options);
          if (formatted === text) { lines.push(`${path}: already formatted`); continue; }
          await writeFile(path, formatted);
          changed(path);
          lines.push(`${path}: formatted`);
        } catch (e) {
          // A syntax error or a file biome.json leaves out; anything else is the formatter failing to load.
          if (!(e instanceof FormatError)) throw e;
          lines.push(`${path}: not formatted, ${e.message}`);
        }
      }
      return lines.join("\n");
    },
  };
}
