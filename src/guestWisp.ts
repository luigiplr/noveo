// Real sockets for the guest, when Noveo Relay is paired: its loopback Wisp server
// (desktop/src-tauri/src/wisp.rs) becomes unkernel's network backend, so TCP from Linux leaves
// from the visitor's own machine with TLS end to end. Asked once per boot, before the kernel
// starts: a snapshot keeps only the network card, and its backend is whatever this boot gives.
// Without a paired Relay (or with an older one, which has no Wisp server) the guest goes through
// the page instead (src/guestNet.ts).
import { RELAY_URL, relayToken } from "./relay";

export type RelayWisp = { servers: string[]; redact: (line: string) => string };

/** The Relay's Wisp server for this boot, or null. Never asks Chrome for local network access unprompted: only with a saved token. */
export async function relayWisp(): Promise<RelayWisp | null> {
  const token = await relayToken().catch(() => "");
  if (!token) return null;
  try {
    const r = await fetch(`${RELAY_URL}/health`, { method: "POST", headers: { "x-v0id-relay": token }, cache: "no-store", signal: AbortSignal.timeout(1200) });
    if (!r.ok) return null;
    const { wisp } = (await r.json()) as { wisp?: number };
    if (!Number.isInteger(wisp) || wisp! < 1024 || wisp! > 65535) return null;
    // A browser WebSocket can't send headers, so the token rides in the query. unkernel logs the
    // server's address; redact keeps it out of the boot log.
    const server = `ws://127.0.0.1:${wisp}/?token=${encodeURIComponent(token)}`;
    const secret = encodeURIComponent(token);
    return { servers: [server], redact: (line) => line.split(secret).join("…") };
  } catch {
    return null;
  }
}
