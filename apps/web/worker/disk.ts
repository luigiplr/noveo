// The Linux images, when the Service Worker is not answering for them (a page it does not
// control yet). The Worker runs for these only because they are not files: every piece they
// are made of is on the asset host (scripts/split-disk.mjs, under unk/<version>/; src/assetHost.ts),
// cached at the edge. /unk/disk.json, which names the current bake, is a static asset of the
// deploy. This stitches the same answers sw/disk-sw.js gives:
//   /unk/<data>      Range requests over the 4 GiB data disk, from its 4 MiB blocks (zeros elsewhere)
//   /unk/<distro>    Range requests over alpine.erofs (static assets answer a Range with 200)
//   /unk/<snapshot>  the snapshot's parts end to end
// Pieces are packed as index.json says (zstd, or gzip in older bakes); this unpacks them
// before answering. Workers can't compile Wasm at run time, so zstd is fzstd (plain JS).
import { decompress } from "fzstd";

type Assets = { fetch(request: Request | string): Promise<Response> };
type Encoding = "gzip" | "zstd";
/** How the snapshot is packed: as the blocks are, or one brotli stream cut into parts (scripts/split-disk.mjs). */
type SnapEncoding = Encoding | "br-stream";
type Index = { version: string; data: string; distro: string; snapshot?: string; size: number; block: number; blocks: number[]; encoding?: Encoding; part: number; parts: number; snapshotSize: number; snapEncoding?: SnapEncoding; snapPacked?: number };

/** A piece's bytes, unpacked; `size` is how many there are (fzstd fills one buffer). */
async function unpacked(r: Response, encoding: Encoding | undefined, size: number): Promise<Uint8Array> {
  if (encoding === "zstd") return decompress(new Uint8Array(await r.arrayBuffer()), new Uint8Array(size));
  const body = encoding === "gzip" ? r.body!.pipeThrough(new DecompressionStream("gzip")) : r.body!;
  return new Uint8Array(await new Response(body).arrayBuffer());
}

const HEADERS = { "accept-ranges": "bytes", "content-type": "application/octet-stream", "cross-origin-resource-policy": "same-origin", "cache-control": "no-store" };

async function asset(assets: Assets, origin: string, path: string): Promise<Response> {
  const r = await assets.fetch(new Request(new URL(path, origin)));
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r;
}

const indexes = new Map<string, Promise<Index>>();
function indexFor(pieces: Assets, origin: string, version: string): Promise<Index> {
  if (!indexes.has(version)) {
    const p = asset(pieces, origin, `/unk/${version}/index.json`).then((r) => r.json() as Promise<Index>);
    p.catch(() => indexes.delete(version));
    indexes.set(version, p);
  }
  return indexes.get(version)!;
}

function parseRange(header: string | null, size: number): [number, number] | null {
  const m = header?.match(/^bytes=(\d*)-(\d*)$/);
  if (!m) return null;
  let start = m[1] ? Number(m[1]) : NaN, end = m[2] ? Number(m[2]) : NaN;
  if (Number.isNaN(start)) { start = size - end; end = size - 1; }
  else if (Number.isNaN(end) || end >= size) end = size - 1;
  if (start < 0 || start > end || start >= size) return null;
  return [start, end];
}

function ranged(request: Request, size: number, read: (start: number, end: number) => Promise<Uint8Array>): Promise<Response> | Response {
  if (request.method === "HEAD") return new Response(null, { headers: { ...HEADERS, "content-length": String(size) } });
  const range = parseRange(request.headers.get("range"), size);
  if (!range) return new Response(null, { status: 416, headers: { ...HEADERS, "content-range": `bytes */${size}` } });
  const [start, end] = range;
  return read(start, end).then((body) => new Response(body as Uint8Array<ArrayBuffer>, { status: 206, headers: { ...HEADERS, "content-range": `bytes ${start}-${end}/${size}` } }));
}

/**
 * Answers /unk/<data|distro|snapshot>; null when the path is not one of those. `assets` is the
 * deploy's static assets (for /unk/disk.json), `pieces` fetches a bake's /unk/<version>/… path
 * (from the asset host in production).
 */
export async function serveDisk(request: Request, assets: Assets, pieces: Assets = assets): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/unk/") || (request.method !== "GET" && request.method !== "HEAD")) return null;
  const name = decodeURIComponent(url.pathname.slice("/unk/".length));
  if (name.includes("/")) return null;
  let version = /^(?:data|next)-(.+?)\.(?:img|snap\.gz)$/.exec(name)?.[1];
  version ??= ((await (await asset(assets, url.origin, "/unk/disk.json")).json()) as { version: string }).version;
  const index = await indexFor(pieces, url.origin, version);
  const base = `/unk/${index.version}/`;

  if (name === index.data) {
    const kept = new Set(index.blocks);
    return ranged(request, index.size, async (start, end) => {
      const out = new Uint8Array(end - start + 1);
      const jobs: Promise<void>[] = [];
      for (let n = Math.floor(start / index.block); n * index.block <= end; n++) {
        if (!kept.has(n)) continue;
        const b0 = n * index.block;
        jobs.push(asset(pieces, url.origin, `${base}blocks/${n}`).then(async (r) => {
          const block = await unpacked(r, index.encoding, index.block);
          const from = Math.max(start, b0), to = Math.min(end, b0 + index.block - 1);
          out.set(block.subarray(from - b0, to - b0 + 1), from - start);
        }));
      }
      await Promise.all(jobs);
      return out;
    });
  }
  if (name === index.distro) {
    const whole = new Uint8Array(await (await asset(pieces, url.origin, base + index.distro)).arrayBuffer());
    if (!request.headers.has("range") && request.method === "GET") return new Response(whole, { headers: HEADERS });
    return ranged(request, whole.length, async (s, e) => whole.slice(s, e + 1));
  }
  if (index.snapshot && name === index.snapshot && index.parts) {
    if (request.method === "HEAD") return new Response(null, { headers: { ...HEADERS, "content-length": String(index.snapshotSize) } });
    // One brotli stream: its parts end to end, sent as Content-Encoding: br for the browser to
    // decode (encodeBody "manual": as it is, not compressed again), so the Worker unpacks nothing.
    if (index.snapEncoding === "br-stream") {
      const { readable, writable } = new FixedLengthStream(index.snapPacked ?? 0);
      (async () => {
        for (let i = 0; i < index.parts; i++) await (await asset(pieces, url.origin, `${base}snap/${i}`)).body!.pipeTo(writable, { preventClose: i < index.parts - 1 });
      })().catch((e) => writable.abort(e).catch(() => {}));
      // encodeBody is Cloudflare's, not in the DOM's ResponseInit.
      return new Response(readable, { headers: { ...HEADERS, "content-encoding": "br" }, encodeBody: "manual" } as ResponseInit & { encodeBody: "manual" });
    }
    const { readable, writable } = new FixedLengthStream(index.snapshotSize);
    (async () => {
      if (!index.snapEncoding) {
        for (let i = 0; i < index.parts; i++) await (await asset(pieces, url.origin, `${base}snap/${i}`)).body!.pipeTo(writable, { preventClose: i < index.parts - 1 });
        return;
      }
      // Packed parts: one at a time, so the Worker holds at most one part unpacked.
      const w = writable.getWriter();
      for (let i = 0; i < index.parts; i++) {
        const size = Math.min(index.part, index.snapshotSize - i * index.part);
        await w.write(await unpacked(await asset(pieces, url.origin, `${base}snap/${i}`), index.snapEncoding as Encoding, size));
      }
      await w.close();
    })().catch((e) => writable.abort(e).catch(() => {}));
    return new Response(readable, { headers: HEADERS });
  }
  return new Response("not found", { status: 404 });
}
