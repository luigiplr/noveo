// The web tools' heavy lifting, as plain functions: run in a Web Worker (web.worker.ts, through
// webWorker.ts) so reading a PDF, packing a repo or scaling an image never stalls the page, and
// on the main thread only where a worker can't start. HTML to markdown stays on the main thread:
// it needs DOMParser, which workers don't have.

/** A PDF's text, read with unpdf (PDF.js's serverless build): nothing is sent anywhere. Pages apart with "--- Page n ---". */
export async function pdfText(bytes: Uint8Array): Promise<{ pages: number; text: string; title?: string }> {
  const { extractText, getDocumentProxy, getMeta } = await import("unpdf");
  // PDF.js takes the buffer over: the caller moved it here (webWorker.ts), so it is ours to give.
  const doc = await getDocumentProxy(bytes);
  try {
    const [{ totalPages, text }, meta] = await Promise.all([extractText(doc, { mergePages: false }), getMeta(doc).catch(() => null)]);
    const body = text.map((t, i) => `--- Page ${i + 1} ---\n${t.replace(/[ \t]+\n/g, "\n").trim()}`).join("\n\n");
    const title = typeof meta?.info?.Title === "string" && meta.info.Title.trim() ? meta.info.Title.trim() : undefined;
    return { pages: totalPages, text: body, title };
  } finally {
    // unpdf's type leaves out destroy(); PDF.js has it, and it frees the parsed document.
    void (doc as unknown as { destroy?: () => Promise<void> }).destroy?.();
  }
}

/** Base64 (GitHub's blob API, line-wrapped) to bytes. */
export function fromBase64(b64: string): Uint8Array {
  const s = atob(b64.replace(/\s/g, ""));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export type Scaled = { data: string; mimeType: string; width: number; height: number; from: [number, number] };

/** A raster image (not SVG: that needs an <img>, so the main thread) scaled to `side` on its longest side, as base64. */
export async function scaleImage(bytes: Uint8Array, type: string, side: number): Promise<Scaled> {
  const bmp = await createImageBitmap(new Blob([bytes as BlobPart], { type }));
  const scale = Math.min(1, side / Math.max(bmp.width, bmp.height));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * scale)), Math.max(1, Math.round(bmp.height * scale)));
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const from: [number, number] = [bmp.width, bmp.height];
  bmp.close();
  const mimeType = /png|gif/.test(type) ? "image/png" : "image/jpeg";
  const blob = await canvas.convertToBlob(mimeType === "image/png" ? { type: mimeType } : { type: mimeType, quality: 0.85 });
  return { data: toBase64(new Uint8Array(await blob.arrayBuffer())), mimeType, width: canvas.width, height: canvas.height, from };
}

// --- A tar of the files ------------------------------------------------------------------------
// Plain ustar, written here: the guest's tar unpacks it in one exec. Not nanotar: it writes
// only the 100-byte name field, and repo paths are often longer; ustar's prefix field takes
// paths up to 255 bytes, enough for nearly every repo (a longer one is left out).

const enc = new TextEncoder();

export function tar(files: { path: string; data: Uint8Array; exec: boolean }[]): Uint8Array {
  // Sized first, then written once into one buffer (padding and the end blocks are its zeros).
  const mtime = Math.floor(Date.now() / 1000);
  const entries = files.flatMap((f) => { const h = ustarHeader(f.path, f.data.length, f.exec, mtime); return h ? [{ h, data: f.data }] : []; });
  const out = new Uint8Array(entries.reduce((n, e) => n + 512 + Math.ceil(e.data.length / 512) * 512, 0) + 1024);
  let at = 0;
  for (const e of entries) {
    out.set(e.h, at);
    out.set(e.data, at + 512);
    at += 512 + Math.ceil(e.data.length / 512) * 512;
  }
  return out;
}

function ustarHeader(path: string, length: number, exec: boolean, mtime: number): Uint8Array | null {
  const full = enc.encode(path);
  let name = full, prefix = new Uint8Array();
  if (full.length > 100) {
    // Split at a slash so the name part fits in 100 bytes and the prefix in 155.
    let cut = -1;
    for (let i = full.length - 101; i < full.length; i++) if (i > 0 && full[i] === 0x2f && i <= 155) { cut = i; break; }
    if (cut < 0) return null;
    prefix = full.slice(0, cut);
    name = full.slice(cut + 1);
  }
  const h = new Uint8Array(512);
  const put = (bytes: Uint8Array, at: number) => h.set(bytes, at);
  const oct = (n: number, len: number) => enc.encode(n.toString(8).padStart(len - 1, "0") + "\0");
  put(name, 0);
  put(oct(exec ? 0o755 : 0o644, 8), 100);
  put(oct(0, 8), 108);
  put(oct(0, 8), 116);
  put(oct(length, 12), 124);
  put(oct(mtime, 12), 136);
  h.fill(0x20, 148, 156); // the checksum counts its own field as spaces
  h[156] = 0x30; // a regular file
  put(enc.encode("ustar\0"), 257);
  put(enc.encode("00"), 263);
  put(prefix, 345);
  let sum = 0;
  for (const b of h) sum += b;
  put(enc.encode(sum.toString(8).padStart(6, "0") + "\0 "), 148);
  return h;
}
