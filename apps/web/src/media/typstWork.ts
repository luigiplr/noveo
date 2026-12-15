// Typst to PDF with typst.ts's Wasm compiler, run in typst.worker.ts. Nothing it loads comes
// from a third party: the fonts are Vite assets, the compiler's .wasm (about 27 MiB) is on the
// asset host in a build (typst.ts imports it with `?large`, which a worker's bundle can't), and
// typst.ts's own font download (from jsDelivr) is switched off. Packages (@preview/…) aren't
// fetched either.
import serifRegular from "@expo-google-fonts/libertinus-serif/400Regular/LibertinusSerif_400Regular.ttf?url";
import serifItalic from "@expo-google-fonts/libertinus-serif/400Regular_Italic/LibertinusSerif_400Regular_Italic.ttf?url";
import serifBold from "@expo-google-fonts/libertinus-serif/700Bold/LibertinusSerif_700Bold.ttf?url";
import serifBoldItalic from "@expo-google-fonts/libertinus-serif/700Bold_Italic/LibertinusSerif_700Bold_Italic.ttf?url";
import monoRegular from "@expo-google-fonts/libertinus-mono/400Regular/LibertinusMono_400Regular.ttf?url";
import mathRegular from "@expo-google-fonts/stix-two-math/400Regular/STIXTwoMath_400Regular.ttf?url";
import type { TypstCompiler } from "@myriaddreamin/typst.ts/compiler";

// Libertinus Serif is Typst's default text font; Libertinus Mono stands in for DejaVu Sans Mono,
// and STIX Two Math for New Computer Modern Math (typstRefs.ts's wrapper picks both). Google
// Fonts' STIX Two Math keeps its OpenType MATH table; its Libertinus Math doesn't.
const BUNDLED = [serifRegular, serifItalic, serifBold, serifBoldItalic, monoRegular, mathRegular];

/** `wasm`: the compiler's URL, from the page (typst.ts). */
export type PdfRequest = { wasm: string; main: string; files: { path: string; bytes: Uint8Array }[]; fonts: Uint8Array[] };
export type PdfResult = { pdf?: Uint8Array; diagnostics: string[] };

let compiler: Promise<TypstCompiler> | undefined;
let fontKey = "";

async function load(wasm: string, fonts: Uint8Array[]): Promise<TypstCompiler> {
  // Fonts go in when the compiler is built, so other project fonts mean a new one.
  const key = fonts.map((f) => f.length).join(",");
  if (compiler && key === fontKey) return compiler;
  fontKey = key;
  compiler = (async () => {
    const [{ createTypstCompiler }, { loadFonts }, bundled] = await Promise.all([
      import("@myriaddreamin/typst.ts/compiler"),
      import("@myriaddreamin/typst.ts/dist/esm/options.init.mjs"),
      Promise.all(BUNDLED.map(async (url) => new Uint8Array(await (await fetch(url)).arrayBuffer()))),
    ]);
    const c = createTypstCompiler();
    await c.init({ getModule: () => wasm, beforeBuild: [loadFonts([...bundled, ...fonts], { assets: false })] });
    return c;
  })();
  compiler.catch(() => { compiler = undefined; });
  return compiler;
}

export async function makePdf(req: PdfRequest): Promise<PdfResult> {
  const c = await load(req.wasm, req.fonts);
  const { CompileFormatEnum } = await import("@myriaddreamin/typst.ts/compiler");
  c.resetShadow();
  for (const f of req.files) c.mapShadow(`/${f.path}`, f.bytes);
  const out = await c.compile({ mainFilePath: `/${req.main}`, format: CompileFormatEnum.pdf, diagnostics: "unix" });
  return { pdf: out.result, diagnostics: (out.diagnostics ?? []).map(String) };
}
