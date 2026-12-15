// Image re-encoding with jSquash (Squoosh's codecs as Wasm), run in image.worker.ts. Each codec
// loads on first use; its .wasm is a Vite asset on our own origin (the packages find it with
// `new URL(..., import.meta.url)`). Decoding is the browser's own (createImageBitmap), which
// reads every format a page can show; only encoding and resizing need the Wasm.

export type ImageFormat = "webp" | "avif" | "jpeg" | "png";
export type OptimizeRequest = { format: ImageFormat; maxWidth?: number; quality?: number; sourceType: string };
export type OptimizeResult = { bytes: Uint8Array; width: number; height: number; resized: boolean };

const MAX_PIXELS = 50e6;
export const IMAGE_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", avif: "image/avif", bmp: "image/bmp" };
const EXT: Record<ImageFormat, string> = { webp: "webp", avif: "avif", jpeg: "jpg", png: "png" };

/** Where a result goes: beside the original (hero.png → hero.webp, or hero.min.png in the same format), or over it. */
export function targetPath(path: string, format: ImageFormat, replace: boolean): string {
  const dot = path.lastIndexOf(".");
  const ext = path.slice(dot + 1).toLowerCase();
  const base = path.slice(0, dot);
  const same = IMAGE_TYPES[ext] === IMAGE_TYPES[EXT[format]];
  if (replace) return same ? path : `${base}.${EXT[format]}`;
  return same ? `${base}.min.${ext}` : `${base}.${EXT[format]}`;
}

async function decode(bytes: Uint8Array, type: string) {
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type }));
  try {
    if (bitmap.width * bitmap.height > MAX_PIXELS) throw new Error(`${bitmap.width}×${bitmap.height} is over ${MAX_PIXELS / 1e6} megapixels.`);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(bitmap, 0, 0);
    return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
  }
}

/** `bytes` as `format`, no wider than maxWidth (aspect kept). */
export async function optimizeImage(bytes: Uint8Array, req: OptimizeRequest): Promise<OptimizeResult> {
  const sourceIsPng = req.sourceType === "image/png";
  let image = await decode(bytes, req.sourceType);
  const resized = Boolean(req.maxWidth && image.width > req.maxWidth);
  if (resized) {
    const { default: resize } = await import("@jsquash/resize");
    const width = Math.round(req.maxWidth!);
    image = await resize(image, { width, height: Math.max(1, Math.round((image.height * width) / image.width)), method: "lanczos3", fitMethod: "stretch", premultiply: true, linearRGB: true });
  }
  const { width, height } = image;
  const quality = req.quality === undefined ? undefined : Math.min(100, Math.max(1, Math.round(req.quality)));
  let out: ArrayBuffer | Uint8Array;
  switch (req.format) {
    case "webp":
      out = await (await import("@jsquash/webp/encode")).default(image, { quality: quality ?? 80 });
      break;
    case "avif": {
      const [avif, { defaultOptions }] = await Promise.all([avifEncoder(), import("@jsquash/avif/meta.js")]);
      const encoded = avif.encode(new Uint8Array(image.data.buffer), width, height, { ...defaultOptions, quality: quality ?? 55 });
      if (!encoded) throw new Error("AVIF encoding failed.");
      out = encoded;
      break;
    }
    case "jpeg":
      out = await (await import("@jsquash/jpeg/encode")).default(image, { quality: quality ?? 80 });
      break;
    case "png": {
      const png = await oxipng();
      // A PNG kept at its size is optimised from its own bytes, so nothing about it changes but the size.
      out = sourceIsPng && !resized ? png.optimise(bytes, 3, false, true) : png.optimise_raw(image.data, width, height, 3, false, true);
      break;
    }
  }
  return { bytes: out instanceof Uint8Array ? out : new Uint8Array(out), width, height, resized };
}

// AVIF and oxipng come as single-threaded builds, taken directly: the packages' own entries
// switch to a pool of one worker per core whenever threads are available (they are, since the
// page is cross-origin isolated), which is more load than a tool run should put on the machine.
let avifModule: Promise<import("@jsquash/avif/codec/enc/avif_enc.js").AVIFModule> | undefined;
const avifEncoder = () =>
  (avifModule ??= Promise.all([import("@jsquash/avif/codec/enc/avif_enc.js"), import("@jsquash/avif/utils.js")]).then(([factory, { initEmscriptenModule }]) => initEmscriptenModule(factory.default)));

let oxipngModule: Promise<typeof import("@jsquash/oxipng/codec/pkg/squoosh_oxipng.js")> | undefined;
const oxipng = () =>
  (oxipngModule ??= import("@jsquash/oxipng/codec/pkg/squoosh_oxipng.js").then(async (m) => {
    await m.default();
    return m;
  }));
