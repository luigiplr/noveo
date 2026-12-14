// Whether a failed request was refused (final) or its connection dropped (worth a retry). Pure,
// for scripts/model-retry.test.mjs. The page can't probe the host to tell them apart: its
// cross-origin isolation (COEP) blocks a no-cors request whatever the host answers.

/** An error that says the request was refused, not that the connection dropped. */
export function refused(e: unknown): boolean {
  const name = (e as Error)?.name, message = String((e as Error)?.message ?? "");
  if (name === "BlockedByBrowser") return true;
  // The extension's own fetch failing on the network is still worth a retry; anything else it says is final.
  return name === "ExtensionError" && !/failed to fetch|networkerror|network error|timed out|ERR_(INTERNET|NETWORK|CONNECTION|NAME)/i.test(message);
}
