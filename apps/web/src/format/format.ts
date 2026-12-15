// Code formatting in the tab, with no Linux: Biome's formatter as dprint-plugin-biome's Wasm,
// run by @dprint/formatter. Biome's own @biomejs/wasm-web is a 70 MB file, over Workers Static
// Assets' 25 MiB per-file cap, and oxc's formatter has no browser build; this plugin is Biome's
// formatter alone, at 10 MB, loaded from our own origin the first time something is formatted.
import pluginUrl from "@dprint/biome/plugin.wasm?url";
import type { Formatter } from "@dprint/formatter";
import { linuxBooted, readFile } from "@/linux";
import { FORMAT_CONFIG_FILES, formatOptionsFrom, type FormatOptions } from "./formatOptions";

/** What Biome's formatter takes: JS, TS (with JSX), JSON and CSS. */
export const FORMATTABLE = /\.(m?[jt]sx?|c[jt]s|jsonc?|css)$/i;

let formatter: Promise<Formatter> | null = null;
const load = () =>
  (formatter ??= import("@dprint/formatter")
    .then((m) => m.createStreaming(fetch(pluginUrl)))
    .catch((e: unknown) => {
      formatter = null;
      throw e;
    }));

/** The open project's options (biome.json, .prettierrc…), or the defaults before Linux is up. */
export async function projectFormatOptions(): Promise<FormatOptions> {
  if (!linuxBooted()) return formatOptionsFrom(() => null);
  const texts = new Map(await Promise.all(FORMAT_CONFIG_FILES.map(async (n) => [n, await readFile(n).catch(() => null)] as const)));
  return formatOptionsFrom((n) => texts.get(n) ?? null);
}

let lastConfig = "";
/** `text` formatted as `path`'s language; throws on a syntax error. */
export async function formatCode(path: string, text: string, options: FormatOptions): Promise<string> {
  const f = await load();
  const key = JSON.stringify(options);
  if (key !== lastConfig) {
    f.setConfig(options.global, options.plugin);
    lastConfig = key;
  }
  return f.formatText({ filePath: path, fileText: text });
}
