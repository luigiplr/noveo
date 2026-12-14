// The bridge on Noveo's own pages: window.postMessage from the page (any browser) to a runtime
// port to the background, one port per request, and the response back. It answers a ping with
// "hello", so the page knows the extension is there and which protocol it speaks.
import { EXTENSION, PAGE, PORT, PROTOCOL_VERSION, type ExtensionMessage, type FetchEvent, type PageMessage } from "@noveo/protocol";

export default defineContentScript({
  // noveo.dev; vøid.dev (punycode, as browsers match it) and v0id.build, which redirect to it; and
  // local development on any port.
  matches: ["https://noveo.dev/*", "https://xn--vid-0na.dev/*", "https://v0id.build/*", "http://localhost/*", "http://127.0.0.1/*", "https://noveo.localhost/*"],
  runAt: "document_start",
  main() {
    const post = (m: ExtensionMessage) => window.postMessage(m, location.origin);
    const hello = () => post({ source: EXTENSION, type: "hello", version: browser.runtime.getManifest().version, protocol: PROTOCOL_VERSION });
    const ports = new Map<string, ReturnType<typeof browser.runtime.connect>>();

    window.addEventListener("message", (e: MessageEvent<PageMessage>) => {
      // Only this page itself, never a frame or another origin.
      if (e.source !== window || e.origin !== location.origin || e.data?.source !== PAGE) return;
      const m = e.data;
      if (m.type === "ping") { hello(); return; }
      if (m.type === "abort") { ports.get(m.id)?.disconnect(); ports.delete(m.id); return; }
      if (m.type === "fetch") {
        const port = browser.runtime.connect({ name: PORT });
        ports.set(m.id, port);
        port.onMessage.addListener((ev: FetchEvent) => {
          post({ source: EXTENSION, id: m.id, ...ev });
          if (ev.type === "end" || ev.type === "error") { port.disconnect(); ports.delete(m.id); }
        });
        port.onDisconnect.addListener(() => {
          if (ports.delete(m.id)) post({ source: EXTENSION, id: m.id, type: "error", message: "The extension stopped the request." });
        });
        port.postMessage({ request: m.request });
      }
    });
    hello();
  },
});
