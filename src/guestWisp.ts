// Real sockets for the guest, when Noveo Relay is paired: its loopback Wisp server
// (desktop/src-tauri/src/wisp.rs) becomes unkernel's network backend, so TCP from Linux leaves
// from the visitor's own machine with TLS end to end. Asked once per boot, before the kernel
// starts: a snapshot keeps only the network card, and its backend is whatever this boot gives.
// Without a paired Relay (or with an older one, which has no Wisp server) the guest goes through
// the page instead (src/guestNet.ts).
import { relayHealth, relayWispQuery } from "./relay";

export type RelayWisp = { servers: string[]; redact: (line: string) => string };

/** The Relay's Wisp server for this boot, or null. Never asks Chrome for local network access unprompted: only once paired. */
export async function relayWisp(): Promise<RelayWisp | null> {
  try {
    const health = await relayHealth();
    const wisp = health?.wisp;
    if (!Number.isInteger(wisp) || wisp! < 1024 || wisp! > 65535) return null;
    // A browser WebSocket can't send headers, so a one-time signature rides in the query (it
    // expires within a minute). unkernel logs the server's address; redact keeps it out of the boot log.
    const query = await relayWispQuery("/");
    if (!query) return null;
    const secret = query.slice(query.indexOf("=") + 1);
    return { servers: [`ws://127.0.0.1:${wisp}/?${query}`], redact: (line) => line.split(secret).join("…") };
  } catch {
    return null;
  }
}
