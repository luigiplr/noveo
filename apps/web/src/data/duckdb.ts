// query_data's engine (src/tools/data.ts): DuckDB-Wasm in a worker of this tab, self-hosted.
// The multithreaded build when the page is cross-origin isolated (it is, worker/headers.ts),
// the single-threaded one otherwise or when that fails. One database for the tab, made on the
// first call and ended after a quiet spell; each call registers its files and drops them after.
import type { AsyncDuckDB } from "@duckdb/duckdb-wasm";
import coiWasm from "@duckdb/duckdb-wasm/dist/duckdb-coi.wasm?gzip";
import ehWasm from "@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?gzip";
import coiWorker from "@duckdb/duckdb-wasm/dist/duckdb-browser-coi.worker.js?url";
import coiPthread from "@duckdb/duckdb-wasm/dist/duckdb-browser-coi.pthread.worker.js?url";
import ehWorker from "@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url";
import { formatTable, MAX_ROWS } from "./table.ts";

const IDLE_MS = 2 * 60_000;
let db: Promise<AsyncDuckDB> | null = null;
let idle: ReturnType<typeof setTimeout> | undefined;
let queue: Promise<unknown> = Promise.resolve();

/** A build's Wasm is gzipped (vite-gzip-asset.ts): unpacked here into a blob URL for the worker. */
async function wasmUrl(asset: { url: string; gzip: boolean }): Promise<{ url: string; done(): void }> {
  if (!asset.gzip) return { url: asset.url, done() {} };
  const res = await fetch(asset.url);
  if (!res.ok) throw new Error(`DuckDB didn't load (HTTP ${res.status}).`);
  const packed = await res.blob();
  // A host that already sent it with Content-Encoding: gzip has had fetch unpack it.
  const head = new Uint8Array(await packed.slice(0, 2).arrayBuffer());
  const raw = head[0] === 0x1f && head[1] === 0x8b ? packed.stream().pipeThrough(new DecompressionStream("gzip")) : packed.stream();
  const url = URL.createObjectURL(await new Response(raw, { headers: { "content-type": "application/wasm" } }).blob());
  return { url, done: () => URL.revokeObjectURL(url) };
}

async function start(threads: boolean): Promise<AsyncDuckDB> {
  const duckdb = await import("@duckdb/duckdb-wasm");
  const worker = new Worker(threads ? coiWorker : ehWorker);
  const instance = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  const wasm = await wasmUrl(threads ? coiWasm : ehWasm);
  try {
    await instance.instantiate(wasm.url, threads ? coiPthread : null);
    await instance.open({ maximumThreads: threads ? Math.min(4, navigator.hardwareConcurrency || 2) : 1, query: { castDecimalToDouble: true, castTimestampToDate: true } });
    return instance;
  } catch (e) {
    await instance.terminate().catch(() => {});
    throw e;
  } finally {
    wasm.done();
  }
}

function database(): Promise<AsyncDuckDB> {
  db ??= (globalThis.crossOriginIsolated ? start(true).catch(() => start(false)) : start(false)).catch((e: unknown) => {
    db = null;
    throw e;
  });
  return db;
}

function restLater() {
  clearTimeout(idle);
  idle = setTimeout(() => {
    const d = db;
    db = null;
    void d?.then((x) => x.terminate()).catch(() => {});
  }, IDLE_MS);
}

const isTime = (type: string) => /^(Date|Timestamp)/.test(type);

/** Runs one statement over these files (name in the SQL → bytes) and returns its rows as text. */
export function queryFiles(sql: string, files: Map<string, Uint8Array>): Promise<string> {
  const run = async () => {
    clearTimeout(idle);
    const instance = await database();
    const conn = await instance.connect();
    try {
      for (const [name, bytes] of files) await instance.registerFileBuffer(name, bytes);
      const reader = await conn.send(sql, true);
      let columns: { name: string; type: string }[] = [];
      const rows: unknown[][] = [];
      let more = false;
      for await (const batch of reader) {
        if (!columns.length) columns = batch.schema.fields.map((f) => ({ name: f.name, type: String(f.type) }));
        const vectors = columns.map((_, j) => batch.getChildAt(j));
        for (let i = 0; i < batch.numRows; i++) {
          if (rows.length === MAX_ROWS) { more = true; break; }
          rows.push(vectors.map((v, j) => {
            const x: unknown = v?.get(i);
            return typeof x === "number" && isTime(columns[j]!.type) ? new Date(x) : x;
          }));
        }
        if (more) break;
      }
      if (more) await conn.cancelSent().catch(() => false);
      if (!columns.length) columns = (reader.schema?.fields ?? []).map((f) => ({ name: f.name, type: String(f.type) }));
      if (!columns.length) return "OK";
      return `${formatTable(columns.map((c) => c.name), rows, more)}\nTypes: ${columns.map((c) => `${c.name} ${c.type}`).join(", ")}`;
    } finally {
      await conn.close().catch(() => {});
      await instance.dropFiles().catch(() => {});
      restLater();
    }
  };
  const next = queue.then(run, run);
  queue = next.catch(() => {});
  return next;
}
