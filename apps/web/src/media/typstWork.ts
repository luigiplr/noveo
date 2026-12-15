// Typst to PDF with typst.ts's Wasm compiler, run in typst.worker.ts. Everything it loads is on
// our own origin: the compiler's .wasm and the fonts are Vite assets, and typst.ts's own font
// download (from jsDelivr) is switched off. Packages (@preview/…) aren't fetched either. The one
// exception is the math font (src/tools/makePdf.ts).
//
// typst.ts 0.6 (Typst 0.13), not 0.7: 0.7's compiler is a 27 MiB file, over Workers Static
// Assets' 25 MiB per-file cap.
import compilerWasm from "@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm?url";
import serifRegular from "@expo-google-fonts/libertinus-serif/400Regular/LibertinusSerif_400Regular.ttf?url";
import serifItalic from "@expo-google-fonts/libertinus-serif/400Regular_Italic/LibertinusSerif_400Regular_Italic.ttf?url";
import serifBold from "@expo-google-fonts/libertinus-serif/700Bold/LibertinusSerif_700Bold.ttf?url";
import serifBoldItalic from "@expo-google-fonts/libertinus-serif/700Bold_Italic/LibertinusSerif_700Bold_Italic.ttf?url";
import monoRegular from "@expo-google-fonts/libertinus-mono/400Regular/LibertinusMono_400Regular.ttf?url";
import type { TypstCompiler } from "@myriaddreamin/typst.ts/compiler";

// Libertinus Serif is Typst's default text font; Libertinus Mono stands in for DejaVu Sans Mono.
// No math font is bundled: the npm builds of Libertinus Math come from Google Fonts, which
// strips the OpenType MATH table Typst needs, so make_pdf fetches one when a document has math.
const BUNDLED = [serifRegular, serifItalic, serifBold, serifBoldItalic, monoRegular];

export type PdfRequest = { main: string; files: { path: string; bytes: Uint8Array }[]; fonts: Uint8Array[] };
export type PdfResult = { pdf?: Uint8Array; diagnostics: string[] };

let compiler: Promise<TypstCompiler> | undefined;
let fontKey = "";

async function load(fonts: Uint8Array[]): Promise<TypstCompiler> {
  // Fonts go in when the compiler is built, so other project fonts mean a new one.
  const key = fonts.map((f) => f.length).join(",");
  if (compiler && key === fontKey) return compiler;
  fontKey = key;
  compiler = (async () => {
    const [{ createTypstCompiler }, { preloadRemoteFonts }, bundled] = await Promise.all([
      import("@myriaddreamin/typst.ts/compiler"),
      import("@myriaddreamin/typst.ts/dist/esm/options.init.mjs"),
      Promise.all(BUNDLED.map(async (url) => new Uint8Array(await (await fetch(url)).arrayBuffer()))),
    ]);
    const c = createTypstCompiler();
    await c.init({ getModule: () => compilerWasm, beforeBuild: [preloadRemoteFonts([...bundled, ...fonts], { assets: false })] });
    return c;
  })();
  compiler.catch(() => { compiler = undefined; });
  return compiler;
}

export async function makePdf(req: PdfRequest): Promise<PdfResult> {
  const c = await load(req.fonts);
  c.resetShadow();
  for (const f of req.files) c.mapShadow(`/${f.path}`, f.bytes);
  const out = await c.compile({ mainFilePath: `/${req.main}`, format: "pdf", diagnostics: "unix" });
  return { pdf: out.result, diagnostics: (out.diagnostics ?? []).map(String) };
}
