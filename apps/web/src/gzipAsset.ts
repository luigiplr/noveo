// A build ships a file over Workers Static Assets' 25 MiB limit gzipped (vite-gzip-asset.ts):
// DuckDB's and ffmpeg's Wasm. This unpacks one into a blob URL its loader can fetch.

/** A URL for the asset as it was before gzip; call done() once it's loaded. */
export async function gzipAssetUrl(asset: { url: string; gzip: boolean }, type: string, name: string): Promise<{ url: string; done(): void }> {
  if (!asset.gzip) return { url: asset.url, done() {} };
  const res = await fetch(asset.url);
  if (!res.ok) throw new Error(`${name} didn't load (HTTP ${res.status}).`);
  const packed = await res.blob();
  // A host that already sent it with Content-Encoding: gzip has had fetch unpack it.
  const head = new Uint8Array(await packed.slice(0, 2).arrayBuffer());
  const raw = head[0] === 0x1f && head[1] === 0x8b ? packed.stream().pipeThrough(new DecompressionStream("gzip")) : packed.stream();
  const url = URL.createObjectURL(await new Response(raw, { headers: { "content-type": type } }).blob());
  return { url, done: () => URL.revokeObjectURL(url) };
}
