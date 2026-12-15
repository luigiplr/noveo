// Code formatting in the tab, with no Linux: Biome's own Wasm (@biomejs/wasm-web) and its
// workspace API (./biomeFormat.ts). The Wasm is about 70 MB, so a build serves it from the asset
// host (vite-large-asset.ts) and the Service Worker keeps it; it loads the first time something
// is formatted, not with the editor.
import biomeWasm from "@biomejs/wasm-web/biome_wasm_bg.wasm?large";
import type * as Biome from "@biomejs/wasm-web";
import { linuxBooted, readFile } from "@/linux";
import { formatWith } from "./biomeFormat";
import { FORMAT_CONFIG_FILES, formatOptionsFrom, type FormatOptions } from "./formatOptions";

/** What the formatter takes: JS, TS (with JSX), JSON and CSS. */
export const FORMATTABLE = /\.(m?[jt]sx?|c[jt]s|jsonc?|css)$/i;

let biome: Promise<typeof Biome> | null = null;
const load = () =>
  (biome ??= import("@biomejs/wasm-web")
    .then(async (m) => {
      await m.default({ module_or_path: biomeWasm });
      return m;
    })
    .catch((e: unknown) => {
      biome = null;
      throw e;
    }));

/** The open project's options (biome.json, .prettierrc…), or the defaults before Linux is up. */
export async function projectFormatOptions(): Promise<FormatOptions> {
  if (!linuxBooted()) return formatOptionsFrom(() => null);
  const texts = new Map(await Promise.all(FORMAT_CONFIG_FILES.map(async (n) => [n, await readFile(n).catch(() => null)] as const)));
  return formatOptionsFrom((n) => texts.get(n) ?? null);
}

/** `text` formatted as `path`'s language; throws a FormatError on a syntax error. */
export async function formatCode(path: string, text: string, options: FormatOptions): Promise<string> {
  return formatWith(await load(), path, text, options);
}
