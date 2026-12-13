// Direct browser fetch first. If CORS blocks the request, the Noveo Network browser extension
// (src/extension.ts, apps/extension) makes it when it is installed; otherwise the optional Rust
// companion (src/relay.ts, desktop/) retries it over a paired loopback socket. Either way it
// goes from the visitor's own browser or machine. Nothing goes through Noveo's infrastructure.

/** A fetch that failed because the site doesn't allow browser requests (or is unreachable). */
export class BlockedByBrowser extends Error {
  constructor(readonly url: string, cause?: unknown) {
    super(`${new URL(url).host} doesn't allow requests from a browser tab.`, { cause });
    this.name = "BlockedByBrowser";
  }
}

/**
 * The browser's fetch, with one change: a network/CORS failure becomes a
 * `BlockedByBrowser` naming the host, so callers can say plainly what can't be reached.
 */
export const netFetch: typeof fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  try {
    return await fetch(input, init);
  } catch (err) {
    if ((err as Error)?.name === "AbortError") throw err;
    const ext = await import("./extension");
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
  }
};

/**
 * For hosts that never allow a browser (ChatGPT's sign-in and Codex): straight through the
 * paired Noveo Relay when there is one, skipping a direct attempt that can only fail;
 * otherwise netFetch (the extension, then the Relay's prompt).
 */
export const relayFirstFetch: typeof fetch = async (input, init) => {
  const relay = await import("./relay");
  return (await relay.relayToken()) ? relay.relayFetch(input, init) : netFetch(input, init);
};

/** @deprecated The relay is gone; this is `netFetch`. Kept so older imports still work. */
export const tunnelFetch = netFetch;

/** Whether the optional desktop companion is running. */
export const relayAvailable = (): Promise<boolean> => import("./relay").then((m) => m.relayHealthy());

/** @deprecated No relay: callers should not connect anywhere with this. */
export const wispUrl = () => "";
