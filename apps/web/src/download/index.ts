// The page's door to ./core.js, the download code the Service Worker shares (see there). The
// script defines globalThis.noveoDownload when it runs; this gives it types.
import "./core.js";

type FetchOptions = {
  init?: RequestInit;
  /** The exact size: the body goes straight into one buffer, and a longer or shorter one fails. */
  expected?: number;
  /** Each chunk's byte count as it arrives; negative when a failed attempt's bytes are taken back. */
  onBytes?: (n: number) => void;
  tries?: number;
};

type Download = {
  PARALLEL: { now: number; idle: number };
  fetchBytes(url: string | URL, opts?: FetchOptions): Promise<Uint8Array>;
  pool<T>(next: () => T | undefined, parallel: number, run: (item: T) => Promise<unknown>, opts?: { keepGoing?: boolean }): Promise<void>;
  each<T>(items: readonly T[], parallel: number, run: (item: T) => Promise<unknown>, opts?: { keepGoing?: boolean }): Promise<void>;
};

const d = (globalThis as unknown as { noveoDownload: Download }).noveoDownload;

export const { PARALLEL, fetchBytes, each } = d;
