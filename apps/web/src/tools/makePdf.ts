// make_pdf: Typst source (inline or a project .typ file) to a PDF in the project, compiled in
// the tab (src/media/typstWork.ts). The files the document reads are found in its source.
import type { HostTool } from "./types";
import { readFile } from "@/linux";
import { resolveRef, typstRefs, wrapperSource } from "@/media/typstRefs";
import { appPath, kb, readBytes, writeBytes } from "./projectFiles";

const MAX_FILES = 60;
const MAX_TOTAL = 60 * 2 ** 20;
const WRAPPER = ".noveo-make-pdf.typ";
const INLINE = ".noveo-inline.typ";
const enc = new TextEncoder();
const dec = new TextDecoder();

export function makePdfTool(changed: (path: string) => void): HostTool {
  return {
    name: "make_pdf",
    description: "Compiles Typst to a PDF in the project, in the tab. Pass a .typ file or inline source. Images, includes and data files it names are read from the project. Fonts: Libertinus Serif and Mono, STIX Two Math, plus any .ttf/.otf passed in fonts. No @preview packages.",
    idempotent: false,
    writes: true,
    inputSchema: {
      type: "object",
      properties: {
        file: { type: "string", description: "A .typ file in the project." },
        source: { type: "string", description: "Inline Typst source, instead of file. Paths in it are from the project root." },
        output: { type: "string", description: "Where the PDF goes. Default: beside file, or document.pdf." },
        fonts: { type: "array", items: { type: "string" }, description: "Extra .ttf/.otf files in the project." },
      },
    },
    async execute(input: { file?: string; source?: string; output?: string; fonts?: string[] }) {
      const source = typeof input.source === "string" && input.source.trim() !== "" ? input.source : null;
      const inline = source !== null;
      if (!inline && !input.file) throw new Error("Pass file or source.");
      const main = inline ? INLINE : appPath(input.file!);
      const output = appPath(input.output ?? (inline ? "document.pdf" : main.replace(/\.typ$/i, "") + ".pdf"));
      if (!output.toLowerCase().endsWith(".pdf")) throw new Error("output must end in .pdf.");

      // The document and everything it reads, following includes and imports.
      const files = new Map<string, Uint8Array>();
      let total = 0;
      const missing: string[] = [];
      const queue: { path: string; text: string }[] = [];
      if (source !== null) {
        files.set(main, enc.encode(source));
        queue.push({ path: main, text: source });
      } else {
        const text = await readFile(main);
        if (text === null) throw new Error(`${main} not found.`);
        files.set(main, enc.encode(text));
        queue.push({ path: main, text });
      }
      while (queue.length) {
        const { path, text } = queue.shift()!;
        for (const ref of typstRefs(text)) {
          const p = resolveRef(path, ref);
          if (!p || files.has(p)) continue;
          if (files.size >= MAX_FILES) break;
          const bytes = await readBytes(p, MAX_TOTAL - total).catch(() => null);
          if (!bytes) { missing.push(p); continue; }
          total += bytes.length;
          files.set(p, bytes);
          if (p.endsWith(".typ")) queue.push({ path: p, text: dec.decode(bytes) });
        }
      }
      files.set(WRAPPER, enc.encode(wrapperSource(main)));

      const fonts: Uint8Array[] = [];
      const notes: string[] = [];
      for (const f of input.fonts ?? []) {
        const bytes = await readBytes(appPath(f), 30 * 2 ** 20);
        if (bytes) fonts.push(bytes); else missing.push(f);
      }

      const { makePdf } = await import("@/media/typst");
      const out = await makePdf({ main: WRAPPER, files: [...files].map(([path, bytes]) => ({ path, bytes })), fonts });
      notes.push(...out.diagnostics.map((d) => d.replace(WRAPPER, "(wrapper)")));
      if (missing.length) notes.push(`Not in the project: ${missing.join(", ")}`);
      if (!out.pdf) return `No PDF: Typst reported errors.\n${notes.join("\n")}`;
      await writeBytes(output, out.pdf);
      changed(output);
      return [`Wrote ${output} (${kb(out.pdf.length)}).`, ...notes].join("\n");
    },
  };
}
