// Model requests that fail for a moment are tried again here: a provider that is overloaded
// or rate limiting (429, 5xx), or a connection that dropped. Each request gets up to 4 more
// tries, 1, 2, 4 and 8 s apart (or what Retry-After asks, up to 30 s), with a line for the
// user while it waits. libfx's engine also retries a 429 or 5xx by itself, without end; so a
// turn gives up after 10 failures in a row with no success between them, with an error that
// says why, instead of "Thinking" forever. A refused key or sign-in (401, 403) is never
// retried: the turn ends and says to sign in again.
//
// A network failure in a browser looks the same whether the host is down or doesn't allow
// browser requests (CORS). A no-cors request tells them apart: it gets through to a host that
// is up, whatever its CORS. Only a host that can't be reached at all is waited for.

import { refused } from "./refused";
import { detailOf } from "./providerError";
import { endWhenSilent, SILENCE_MS, StalledError } from "./stalled";

/** What the turn is waiting on, for the status line, or null once a request goes out again. */
export type RetryWait = { reason: "busy" | "rate-limit" | "network"; seconds: number; attempt: number };
/** Why the model stopped a turn, when it is one the user must act on or wait out. */
export type ModelTrouble =
  | { kind: "auth"; status: number }
  | { kind: "unavailable"; status: number | null; detail?: string }
  /** Refused outright (a 4xx that isn't auth): the status, the provider's words, and which hop carried it. */
  | { kind: "refused"; status: number; via: Via; detail?: string }
  /** It stopped sending partway through an answer, the connection still open. */
  | { kind: "stalled" }
  /** The hop itself (Noveo Relay or Noveo Network) refused or isn't there: its own reason. */
  | { kind: "hop"; detail: string };
/** How a model request went out: straight from the page, or through Noveo Relay or Noveo Network. */
type Via = "direct" | "relay" | "extension";
const viaOf = (res: Response): Via => {
  const v = res.headers.get("x-noveo-via");
  return v === "relay" || v === "extension" ? v : "direct";
};

const listeners = new Set<(w: RetryWait | null) => void>();
/** Calls `listener` when a model request waits to be tried again (and with null when it goes). */
export function onModelRetry(listener: (w: RetryWait | null) => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
const tell = (w: RetryWait | null) => { for (const l of listeners) l(w); };

let trouble: ModelTrouble | null = null;
/** The trouble seen since the last call (the factory asks after each turn). */
export function takeModelTrouble(): ModelTrouble | null {
  const t = trouble;
  trouble = null;
  return t;
}

/** The provider's own words for the last failed try (its error message), for the turn's error line. */
let lastDetail: string | undefined;

const RETRY_STATUS = new Set([408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524, 529]);
const DELAYS = [1000, 2000, 4000, 8000];
/** Failures in a row (across requests) before the turn gives up. */
const MAX_FAILURES = 10;
let failures = 0;

function sleep(ms: number, signal?: AbortSignal | null) {
  return new Promise<void>((resolve, reject) => {
    const why = (): Error => (signal?.reason instanceof Error ? signal.reason : new DOMException("Aborted", "AbortError"));
    if (signal?.aborted) return reject(why());
    const stop = () => { clearTimeout(t); reject(why()); };
    const t = setTimeout(() => { signal?.removeEventListener("abort", stop); resolve(); }, ms);
    signal?.addEventListener("abort", stop, { once: true });
  });
}

/** Seconds a Retry-After header asks for (delta or date), or null. */
function retryAfter(res: Response): number | null {
  const v = res.headers.get("retry-after")?.trim();
  if (!v) return null;
  const n = Number(v);
  if (Number.isFinite(n)) return Math.max(0, n);
  const at = Date.parse(v);
  return Number.isNaN(at) ? null : Math.max(0, (at - Date.now()) / 1000);
}


/** Thrown when the turn gives up on a provider that keeps failing. */
class ModelUnavailableError extends Error {
  readonly status: number | null;
  constructor(status: number | null) {
    super(status ? `The model kept answering HTTP ${status}; tried ${MAX_FAILURES} times.` : `The model could not be reached; tried ${MAX_FAILURES} times.`);
    this.status = status;
    this.name = "ModelUnavailableError";
  }
}

/** Wraps a fetch so model requests get the retries above. */
export function retryingFetch(net: typeof fetch, silence = SILENCE_MS): typeof fetch {
  return async (input, init) => {
    const req = new Request(input, init);
    const signal = init?.signal ?? req.signal;
    // The caller's own headers go with every try: a Request drops some (User-Agent, which a
    // sign-in sets), and the Relay and the extension read them from here.
    const keep: RequestInit | undefined = init?.headers ? { headers: init.headers } : undefined;
    for (let attempt = 0; ; attempt++) {
      const last = attempt >= DELAYS.length;
      let wait: RetryWait;
      let ms = DELAYS[attempt] ?? 0;
      let status: number | null = null;
      // No answer at all counts as a lost connection: let it go and try again.
      const stall = new AbortController();
      const timer = setTimeout(() => stall.abort(new StalledError()), silence);
      try {
        const res = await net(new Request(req.clone(), { signal: AbortSignal.any([req.signal, stall.signal]) }), keep);
        clearTimeout(timer);
        if (res.status === 401 || res.status === 403) trouble = { kind: "auth", status: res.status };
        else if (!res.ok && !RETRY_STATUS.has(res.status)) trouble = { kind: "refused", status: res.status, via: viaOf(res), detail: await detailOf(res.clone()) };
        if (!RETRY_STATUS.has(res.status)) {
          failures = 0;
          if (trouble?.kind === "stalled") trouble = null; // the engine asked again and got through
          return endWhenSilent(res, silence, () => { trouble = { kind: "stalled" }; });
        }
        status = res.status;
        failures++;
        const after = retryAfter(res);
        // A long rate-limit window, or tries used up: hand it on (the engine says so) or give up.
        if (failures >= MAX_FAILURES) { lastDetail = (await detailOf(res)) ?? lastDetail; trouble = { kind: "unavailable", status, detail: lastDetail }; throw new ModelUnavailableError(status); }
        if (last || (after !== null && after > 30)) return res;
        if (after !== null) ms = Math.max(ms, after * 1000);
        lastDetail = (await detailOf(res)) ?? lastDetail;
        wait = { reason: res.status === 429 ? "rate-limit" : "busy", seconds: Math.round(ms / 1000), attempt: attempt + 1 };
      } catch (e) {
        clearTimeout(timer);
        if (e instanceof ModelUnavailableError) throw e;
        if (signal?.aborted || (e as Error)?.name === "AbortError") throw e;
        // The Relay (and the extension, when there is none) refused or isn't there: say so now,
        // since waiting won't change it.
        if ((e as Error)?.name === "RelayUnavailable") { trouble = { kind: "hop", detail: (e as Error).message }; throw e; }
        // Refused rather than lost: the browser blocked it (CORS), or the extension answered with a
        // reason its request failed. No wait helps; the turn shows the reason. (A probe of the host
        // can't tell this apart here: the page's cross-origin isolation blocks it whatever happens.)
        if (refused(e)) throw e;
        failures++;
        if (last || failures >= MAX_FAILURES) { trouble = { kind: "unavailable", status: null, detail: lastDetail }; throw e; }
        wait = { reason: "network", seconds: Math.round(ms / 1000), attempt: attempt + 1 };
      }
      console.info("[recover]", `model request: ${wait.reason}${status ? ` (HTTP ${status})` : ""}${lastDetail && status ? `: ${lastDetail}` : ""}; trying again in ${wait.seconds} s`);
      tell(wait);
      try {
        await sleep(ms, signal);
        // Offline: wait for the connection to come back (at most 30 s more) before the next try.
        if (wait.reason === "network" && !navigator.onLine) await Promise.race([new Promise((r) => addEventListener("online", r, { once: true })), sleep(30_000, signal)]);
      } finally {
        tell(null);
      }
    }
  };
}

/** The line for a turn that waits on a retry. */
export function retryNote(w: RetryWait): string {
  const when = `trying again in ${w.seconds} s`;
  return w.reason === "rate-limit" ? `Rate limited, ${when}` : w.reason === "busy" ? `The model is busy, ${when}` : `Connection lost, ${when}`;
}

/** Resets the failure count (a new turn starts fresh). */
export function newTurn() {
  failures = 0;
  trouble = null;
  lastDetail = undefined;
}
