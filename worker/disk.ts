// The Linux images from R2. The data disk is stored as its non-empty 4 MiB blocks
// (scripts/split-disk.mjs): `<version>/blocks/<n>` plus `<version>/index.json`. A Range
// request is answered by stitching the blocks it covers and zeros for the empty ones, so
// the browser sees one ordinary 4 GiB file with Range support.
//
// Layout in the bucket:
//   current.json                 { version }              (which bake is live)
//   <version>/disk.json          the manifest the page reads (/unk/disk.json)
//   <version>/index.json         { size, block, blocks[] }
//   <version>/<distro>           alpine.erofs, whole
//   <version>/blocks/<n>         block n of the data disk

type Index = { version: string; data: string; distro: string; size: number; block: number; blocks: number[] };

const cache = new Map<string, Promise<Index>>();
async function indexFor(bucket: R2Bucket, version: string): Promise<Index> {
  if (!cache.has(version)) {
    cache.set(version, (async () => {
      const o = await bucket.get(`${version}/index.json`);
      if (!o) throw new Error(`no index for ${version}`);
      return o.json<Index>();
    })());
  }
  return cache.get(version)!;
}

async function currentVersion(bucket: R2Bucket): Promise<string> {
  const o = await bucket.get("current.json");
  if (!o) throw new Error("no current.json in the bucket");
  return (await o.json<{ version: string }>()).version;
}

const IMMUTABLE = { "cache-control": "public, max-age=31536000, immutable", "accept-ranges": "bytes", "cross-origin-resource-policy": "same-origin" };

function parseRange(header: string | null, size: number): [number, number] | null {
  const m = header?.match(/^bytes=(\d*)-(\d*)$/);
  if (!m) return null;
  let start = m[1] ? Number(m[1]) : NaN, end = m[2] ? Number(m[2]) : NaN;
  if (Number.isNaN(start)) { start = size - end; end = size - 1; }
  else if (Number.isNaN(end) || end >= size) end = size - 1;
  if (start < 0 || start > end || start >= size) return null;
  return [start, end];
}

/** Answers /unk/* from the bucket; null when the path is not one of ours. */
export async function serveDisk(request: Request, bucket: R2Bucket): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/unk/")) return null;
  const name = url.pathname.slice("/unk/".length);
  const version = await currentVersion(bucket);

  if (name === "disk.json") {
    const o = await bucket.get(`${version}/disk.json`);
    return o ? new Response(o.body, { headers: { "content-type": "application/json", "cache-control": "no-cache" } }) : new Response("not found", { status: 404 });
  }

  const index = await indexFor(bucket, version);
  if (name === index.distro) {
    // The distro image is small and stored whole: R2 does the range itself.
    const range = request.headers.get("range");
    const o = await bucket.get(`${version}/${name}`, range ? { range: request.headers } : undefined);
    if (!o) return new Response("not found", { status: 404 });
    const headers = new Headers(IMMUTABLE);
    o.writeHttpMetadata(headers);
    if (range && "range" in o && o.range) {
      const r = o.range as { offset: number; length: number };
      headers.set("content-range", `bytes ${r.offset}-${r.offset + r.length - 1}/${o.size}`);
      return new Response(o.body, { status: 206, headers });
    }
    return new Response(o.body, { headers });
  }

  if (name !== index.data) return new Response("not found", { status: 404 });
  const range = parseRange(request.headers.get("range"), index.size);
  if (request.method === "HEAD" || !range) {
    // A whole 4 GiB GET is never what the guest wants; answer its size and stop there.
    return new Response(null, { status: request.method === "HEAD" ? 200 : 416, headers: { ...IMMUTABLE, "content-length": String(index.size), "content-range": `bytes */${index.size}` } });
  }
  const [start, end] = range;
  const kept = new Set(index.blocks);
  const { readable, writable } = new FixedLengthStream(end - start + 1);
  const pump = (async () => {
    const w = writable.getWriter();
    for (let n = Math.floor(start / index.block); n * index.block <= end; n++) {
      const blockStart = n * index.block;
      const from = Math.max(start, blockStart) - blockStart;
      const to = Math.min(end, blockStart + index.block - 1) - blockStart;
      if (kept.has(n)) {
        const o = await bucket.get(`${version}/blocks/${n}`, { range: { offset: from, length: to - from + 1 } });
        if (!o) throw new Error(`block ${n} missing`);
        await w.write(new Uint8Array(await o.arrayBuffer()));
      } else {
        await w.write(new Uint8Array(to - from + 1));
      }
    }
    await w.close();
  })();
  pump.catch(() => {});
  return new Response(readable, {
    status: 206,
    headers: { ...IMMUTABLE, "content-type": "application/octet-stream", "content-range": `bytes ${start}-${end}/${index.size}` },
  });
}
