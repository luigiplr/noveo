// The second MCP connection over the sandbox's postMessage channel: the extension's client to
// noveo-host (./hostServer.ts). The first connection (Noveo's client to the extension's server)
// is ext-apps' PostMessageTransport, which takes every JSON-RPC message from the frame; this
// one wraps each message as { "noveo/host": message }, which PostMessageTransport ignores, so
// the two share the channel without seeing each other's ids.
//
// Our own because neither the SDK nor ext-apps has a transport for a second link on one
// window; it's the SDK's Transport interface and nothing more. The bootstrap in ./host.ts
// gives the extension the same thing as globalThis.noveoHost.transport().
import type { JSONRPCMessage, Transport } from "@modelcontextprotocol/server";

export const ENVELOPE = "noveo/host";

export class EnvelopeTransport implements Transport {
  onclose?: () => void;
  onerror?: (error: Error) => void;
  onmessage?: (message: JSONRPCMessage) => void;
  #listener = (e: MessageEvent) => {
    if (e.source !== this.peer || (this.origin !== "*" && e.origin !== this.origin)) return;
    const m = e.data?.[ENVELOPE];
    if (m && typeof m === "object" && m.jsonrpc === "2.0") this.onmessage?.(m as JSONRPCMessage);
  };

  /** `peer`: the frame's window. `origin`: the origin its messages must come from. */
  constructor(private readonly peer: Window, private readonly origin: string) {}

  async start() {
    window.addEventListener("message", this.#listener);
  }

  async send(message: JSONRPCMessage) {
    this.peer.postMessage({ [ENVELOPE]: message }, this.origin);
  }

  async close() {
    window.removeEventListener("message", this.#listener);
    this.onclose?.();
  }
}
