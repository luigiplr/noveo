// optimize_images: re-encode and shrink the project's images in the tab (jSquash, src/media).
import type { HostTool } from "./types";
import { IMAGE_TYPES, targetPath, type ImageFormat } from "@/media/imageWork";
import { appPath, expandPaths, kb, readBytes, removeFile, writeBytes } from "./projectFiles";

const MAX_FILES = 50;
const MAX_BYTES = 50 * 2 ** 20;
const FORMATS = new Set(["webp", "avif", "jpeg", "png"]);

export function optimizeImagesTool(changed: (path: string) => void): HostTool {
  return {
    name: "optimize_images",
    description: "Re-encodes PNG/JPEG/WebP/AVIF images in the tab: converts to webp, avif, jpeg or png (lossless oxipng) and can cap the width. Writes each result next to its original (hero.png → hero.webp; same format → hero.min.png) unless replace is true. Reports bytes saved. Not for SVG or GIF.",
    idempotent: false,
    writes: true,
    inputSchema: {
      type: "object",
      properties: {
        paths: { type: "array", items: { type: "string" }, description: "App-relative paths or globs, e.g. public/images/**/*.{png,jpg}." },
        format: { type: "string", enum: ["webp", "avif", "jpeg", "png"], description: "Default webp." },
        maxWidth: { type: "number", description: "Scale down anything wider, keeping the aspect ratio." },
        quality: { type: "number", description: "1-100 for webp/avif/jpeg. Defaults 80, 55, 80." },
        replace: { type: "boolean", description: "Overwrite the original (deleted if the extension changes). Default false." },
      },
      required: ["paths"],
    },
    async execute(input: { paths: string[]; format?: ImageFormat; maxWidth?: number; quality?: number; replace?: boolean }, { signal }) {
      const format: ImageFormat = input.format && FORMATS.has(input.format) ? input.format : "webp";
      const maxWidth = typeof input.maxWidth === "number" && input.maxWidth > 0 ? input.maxWidth : undefined;
      const paths = await expandPaths(Array.isArray(input.paths) ? input.paths : [String(input.paths)]);
      if (!paths.length) return "No files matched.";
      const { optimizeImage } = await import("@/media/images");
      const lines: string[] = [];
      let before = 0;
      let after = 0;
      for (const path of paths.slice(0, MAX_FILES)) {
        if (signal?.aborted) { lines.push("Stopped."); break; }
        const ext = path.split(".").pop()!.toLowerCase();
        const type = IMAGE_TYPES[ext];
        if (!type) { lines.push(`${path}: skipped, ${ext === "svg" ? "SVG is already vector" : ext === "gif" ? "GIF may be animated" : "not an image"}`); continue; }
        try {
          const bytes = await readBytes(path, MAX_BYTES);
          if (!bytes) { lines.push(`${path}: not found`); continue; }
          const size = bytes.length;
          const out = await optimizeImage(bytes, { format, maxWidth, quality: input.quality, sourceType: type });
          const target = appPath(targetPath(path, format, input.replace === true));
          if (out.bytes.length >= size && !out.resized && IMAGE_TYPES[target.split(".").pop()!] === type) { lines.push(`${path}: already as small (${kb(size)})`); continue; }
          await writeBytes(target, out.bytes);
          changed(target);
          if (input.replace && target !== path) {
            await removeFile(path);
            changed(path);
          }
          before += size;
          after += out.bytes.length;
          const note = input.replace && target !== path ? `; ${path} deleted, update references to it` : "";
          lines.push(`${path} → ${target}: ${kb(size)} → ${kb(out.bytes.length)}, ${out.width}×${out.height}${note}`);
        } catch (e) {
          lines.push(`${path}: failed, ${(e as Error).message ?? e}`);
        }
      }
      if (paths.length > MAX_FILES) lines.push(`Only the first ${MAX_FILES} of ${paths.length} files; run again for the rest.`);
      if (before) lines.push(`Saved ${kb(Math.max(0, before - after))} (${Math.round((1 - after / before) * 100)}%).`);
      return lines.join("\n");
    },
  };
}
