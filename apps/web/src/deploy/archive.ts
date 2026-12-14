// Archives and digests for the deployers: .tar.gz (modern-tar, gzipped by the browser's
// CompressionStream; Railway's `up` endpoint takes one), .zip (fflate; the download), SHA
// digests (WebCrypto) and base64.
import { zipSync, type Zippable } from "fflate";
import { packTar } from "modern-tar";
import type { SourceFile } from "./types";

const enc = new TextEncoder();

/** A gzipped tarball of the files under ./, as `railway up` sends. */
export async function tarGzip(files: SourceFile[]): Promise<Uint8Array> {
  const tar = await packTar(files.map((f) => ({ header: { name: `./${f.path}`, size: f.bytes.length, mode: 0o644, type: "file" as const }, body: f.bytes })));
  const gz = new Blob([tar]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(gz).arrayBuffer());
}

/** A .zip of the files under one top-level folder (already-compressed formats stored). */
export function zip(files: SourceFile[], folder: string): Uint8Array {
  const tree: Zippable = {};
  for (const f of files) tree[`${folder}/${f.path}`] = [f.bytes, { level: /\.(png|jpe?g|gif|webp|avif|woff2?|zip|gz|mp4|webm)$/i.test(f.path) ? 0 : 6 }];
  return zipSync(tree);
}

export function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export async function digest(algo: "SHA-1" | "SHA-256", data: Uint8Array | string): Promise<string> {
  const buf = await crypto.subtle.digest(algo, (typeof data === "string" ? enc.encode(data) : data) as BufferSource);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Saves bytes as a file download (the factory page is not sandboxed). */
export function download(bytes: Uint8Array, filename: string, type = "application/octet-stream") {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
