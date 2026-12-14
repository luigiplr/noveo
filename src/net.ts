// Direct browser fetch first, unless the paired desktop Relay is the session default. Without
// that default, a CORS failure uses the Noveo Network browser extension
// (src/extension.ts, apps/extension) makes it when it is installed; otherwise the optional Rust
// companion (src/relay.ts, desktop/) retries it over a paired loopback socket. Either way it
// goes from the visitor's own browser or machine. Nothing goes through Noveo's infrastructure.
import { relayIsUp, relayPreferred, viaRelay, viaTunnel, wayPreference, type NetworkSettings } from "./ui/modelNetwork";

/** A fetch that failed because the site doesn't allow browser requests (or is unreachable). */
export class BlockedByBrowser extends Error {
  constructor(readonly url: string, cause?: unknown) {
    super(`${new URL(url).host} doesn't allow requests from a browser tab.`, { cause });
    this.name = "BlockedByBrowser";
  }
}

/**
 * The browser's fetch when Relay is not the default. A network/CORS failure becomes a
 * `BlockedByBrowser` naming the host, so callers can say plainly what can't be reached.
 */
export const netFetch: typeof fetch = async (input, init) => {
  if (relayPreferred()) return relayedFetch(input, init);
  try {
    return await fetch(input, init);
  } catch (err) {
    if ((err as Error)?.name === "AbortError") throw err;
    return beyondBrowser(input, init);
  }
};

/** netFetch's fallback on its own, for a caller that has already tried the browser: the extension, then the Relay. */
export const beyondBrowser: typeof fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  const ext = await import("./extension");
  // The menu bar app first when it's open, unless the person chose the extension; only it when they chose it.
  const pref = wayPreference();
  if (pref === "relay" || (pref === "auto" && relayIsUp())) {
    try {
      return await (await import("./relay")).relayFetch(input, init);
    } catch (relayError) {
      if (pref === "relay" || (relayError as Error)?.name === "AbortError" || !(await ext.extensionPresent())) throw new BlockedByBrowser(url, relayError);
    }
  }
  if (await ext.extensionPresent()) {
    try {
      return await ext.extensionFetch(input, init);
    } catch (extensionError) {
      if ((extensionError as Error)?.name === "AbortError") throw extensionError;
      throw new BlockedByBrowser(url, extensionError);
    }
  }
  try {
    return await (await import("./relay")).relayFetch(input, init);
  } catch (relayError) {
    throw new BlockedByBrowser(url, relayError);
  }
};

/**
 * A model source's transport, choosing its way on every request: relay-only, browser first, or
 * same-origin direct. A Relay that comes or goes after load changes the next request, so a
 * long-lived caller (fx, the gateway bridge) never has to start over.
 */
export const sourceFetch = (s: NetworkSettings): typeof fetch => (input, init) =>
  viaRelay(s) ? relayedFetch(input, init) : viaTunnel(s) ? netFetch(input, init) : fetch(input, init);

/**
 * A blocked request in one line, with what to do about it: the same words in the guest's
 * curl, npm and git (src/guestFetch.ts) and in the agent's own tools.
 */
export function blockedLine(url: string, err: unknown): string {
  let host = url;
  try { host = new URL(url).host; } catch {}
  const cause = err instanceof BlockedByBrowser ? err.cause : err;
  const why = String((cause as Error)?.message ?? "");
  if ((cause as Error)?.name === "RelayUnavailable" && /isn't running/.test(why)) return `${host} blocks browser requests; start Noveo Relay to reach it.`;
  if ((cause as Error)?.name === "RelayUnavailable" && /rejected/.test(why)) return `${host} blocks browser requests; connect Noveo Relay again in Settings to reach it.`;
  return `${host} blocks browser requests; pair Noveo Relay to reach it.`;
}

/**
 * A request that must not go directly from the page: the installed Noveo Network extension,
 * or the paired Noveo Relay app when there is no extension. Used by OAuth providers whose
 * sign-in and model APIs are explicitly relay-only.
 */
export const relayedFetch: typeof fetch = async (input, init) => {
  const relay = await import("./relay");
  const ext = await import("./extension");
  const pref = wayPreference();
  if (pref === "extension" && await ext.extensionPresent()) return ext.extensionFetch(input, init);
  if ((pref === "relay" || relayIsUp()) && await relay.relayPaired()) return relay.relayFetch(input, init).catch((e: unknown) => { if (pref === "relay") throw e; return viaExtension(e, input, init); });
  if (pref !== "relay" && await ext.extensionPresent()) return ext.extensionFetch(input, init);
  return relay.relayFetch(input, init);
};

/** A Relay that refuses or has stopped (an older version after a pairing change, say) hands the
 *  request to the extension when it is installed, rather than failing the turn. */
async function viaExtension(e: unknown, input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if ((e as Error)?.name !== "RelayUnavailable") throw e;
  const ext = await import("./extension");
  if (!(await ext.extensionPresent())) throw e;
  return ext.extensionFetch(input, init);
}

/**
 * For hosts that never allow a browser (ChatGPT's sign-in and Codex): straight through the
 * paired Noveo Relay when there is one, skipping a direct attempt that can only fail;
 * otherwise netFetch (the extension, then the Relay's prompt).
 */
export const relayFirstFetch: typeof fetch = async (input, init) => {
  const relay = await import("./relay");
  return wayPreference() !== "extension" && (await relay.relayPaired()) ? relay.relayFetch(input, init).catch((e) => viaExtension(e, input, init)) : netFetch(input, init);
};


/** Whether the optional desktop companion is running. */
export const relayAvailable = (): Promise<boolean> => import("./relay").then((m) => m.relayHealthy());
