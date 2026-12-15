// convert_media's engine: ffmpeg.wasm (@ffmpeg/ffmpeg runs it in its own Web Worker), started on
// first use, kept for a minute, and terminated when a run passes its timeout or is cancelled,
// since a running exec can't be interrupted from outside. The next run starts a fresh one.
// The core (GPL-2.0-or-later) loads as its own files from our origin, never inside our bundle:
// its JS as a plain asset and its 32 MB Wasm gzipped (vite-gzip-asset.ts).
import type { FFFSType, FFmpeg } from "@ffmpeg/ffmpeg";
import coreUrl from "@ffmpeg/core?url";
import coreWasm from "@ffmpeg/core/wasm?gzip";
import { gzipAssetUrl } from "@/gzipAsset";

const IDLE_MS = 60_000;
const LOG_LINES = 400;
let ffmpeg: FFmpeg | null = null;
let idle: ReturnType<typeof setTimeout> | undefined;
let log: string[] = [];
let workerFs: FFFSType | undefined;

function kill() {
  clearTimeout(idle);
  ffmpeg?.terminate();
  ffmpeg = null;
}

export class MediaStopped extends Error {}

async function start(): Promise<FFmpeg> {
  const { FFmpeg, FFFSType } = await import("@ffmpeg/ffmpeg");
  workerFs = FFFSType.WORKERFS;
  const f = new FFmpeg();
  f.on("log", ({ message }) => {
    log.push(message);
    if (log.length > LOG_LINES) log.splice(0, log.length - LOG_LINES);
  });
  const wasm = await gzipAssetUrl(coreWasm, "application/wasm", "ffmpeg");
  try {
    await f.load({ coreURL: new URL(coreUrl, location.href).href, wasmURL: wasm.url });
  } catch (e) {
    f.terminate();
    throw e;
  } finally {
    wasm.done();
  }
  return f;
}

// One run at a time: the worker has one ffmpeg and one file system.
let queue: Promise<unknown> = Promise.resolve();

export type FfmpegRun = { name: string; bytes: Uint8Array; args: (input: string, output: string) => string[]; outName: string };

/** Runs ffmpeg on one file; throws MediaStopped on timeout or abort, and an Error with the log's tail when ffmpeg fails. */
export function runFfmpeg(run: FfmpegRun, timeoutMs: number, signal?: AbortSignal): Promise<{ bytes: Uint8Array; log: string[] }> {
  const next = queue.then(() => runNow(run, timeoutMs, signal));
  queue = next.catch(() => {});
  return next;
}

async function runNow(run: FfmpegRun, timeoutMs: number, signal?: AbortSignal): Promise<{ bytes: Uint8Array; log: string[] }> {
  if (signal?.aborted) throw new MediaStopped("Cancelled.");
  clearTimeout(idle);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const stop = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new MediaStopped(`Stopped after ${Math.round(timeoutMs / 1000)} s.`)), timeoutMs);
    onAbort = () => reject(new MediaStopped("Cancelled."));
    signal?.addEventListener("abort", onAbort, { once: true });
  });
  let stopped = false;
  const work = async () => {
    if (!ffmpeg) {
      const started = await start();
      // Stopped while it loaded: this one never becomes the tab's.
      if (stopped) { started.terminate(); throw new MediaStopped("Stopped."); }
      ffmpeg = started;
    }
    const f = ffmpeg;
    log = [];
    // The input is mounted (WORKERFS reads the Blob in place) rather than copied into ffmpeg's memory.
    await f.createDir("/in");
    await f.mount(workerFs!, { blobs: [{ name: run.name, data: new Blob([run.bytes as BlobPart]) }] }, "/in");
    const out = `/${run.outName}`;
    try {
      const code = await f.exec(run.args(`/in/${run.name}`, out));
      if (code !== 0) throw new Error(`ffmpeg failed:\n${log.filter((l) => l.trim()).slice(-12).join("\n")}`);
      const bytes = await f.readFile(out);
      if (typeof bytes === "string") throw new Error("ffmpeg returned text, not a file.");
      return { bytes, log: [...log] };
    } finally {
      await f.unmount("/in").catch(() => {});
      await f.deleteDir("/in").catch(() => {});
      await f.deleteFile(out).catch(() => {});
    }
  };
  try {
    return await Promise.race([work(), stop]);
  } catch (e) {
    if (e instanceof MediaStopped) {
      stopped = true;
      kill();
    }
    throw e;
  } finally {
    clearTimeout(timer);
    if (onAbort) signal?.removeEventListener("abort", onAbort);
    if (ffmpeg) idle = setTimeout(kill, IDLE_MS);
  }
}
