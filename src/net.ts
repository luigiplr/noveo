// Networking from the tab, and nothing else: v0id runs no servers of its own beyond
// static hosting, so every request is the browser's own fetch, from the visitor's own
// network. A site can be reached only if it allows browser requests (CORS). Most model
// APIs, GitHub's REST API and npm's registry do; anything that doesn't is unavailable,
// and the feature that needs it is hidden or says so.
//
// (There used to be a Wisp relay here. It was removed on purpose: no infra of ours.)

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
    throw new BlockedByBrowser(url, err);
  }
};

/** @deprecated The relay is gone; this is `netFetch`. Kept so older imports still work. */
export const tunnelFetch = netFetch;

/** There is no relay any more. Always false; features that needed one stay hidden. */
export const relayAvailable = (): Promise<boolean> => Promise.resolve(false);

/** @deprecated No relay: callers should not connect anywhere with this. */
export const wispUrl = () => "";
