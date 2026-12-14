// The desktop companion over Chrome/Firefox native messaging. No loopback HTTP, no CORS,
// no Private Network Access prompt. The protocol mirrors the extension's normal fetch stream.
import { toBase64, type FetchEvent, type FetchRequest } from "@noveo/protocol";

const HOST = "dev.noveo.relay";

/** What the companion posts back: a FetchEvent tagged with the request's id. */
type NativeMessage = { id?: string; type?: string; status: number; statusText: string; headers: [string, string][]; base64?: string; message?: string } | undefined;

export async function nativeAvailable(): Promise<boolean> {
  try {
    const answer = await browser.runtime.sendNativeMessage(HOST, { type: "health" });
    return answer?.ready === true;
  } catch {
    return false;
  }
}

export function nativeFetch(request: FetchRequest, send: (event: FetchEvent) => void, signal: AbortSignal): void {
  const id = crypto.randomUUID();
  const port = browser.runtime.connectNative(HOST);
  let finished = false;
  const finish = () => { if (!finished) { finished = true; try { port.disconnect(); } catch {} } };
  signal.addEventListener("abort", () => { try { port.postMessage({ type: "abort", id }); } catch {} finish(); }, { once: true });
  port.onMessage.addListener((message: NativeMessage) => {
    if (message?.id !== id) return;
    if (message.type === "head") {
      send({ type: "head", status: message.status, statusText: message.statusText, headers: message.headers });
    } else if (message.type === "chunk") {
      send({ type: "chunk", base64: message.base64 ?? toBase64(new Uint8Array()) });
    } else if (message.type === "end") {
      send({ type: "end" });
      finish();
    } else if (message.type === "error") {
      send({ type: "error", message: message.message ?? "Relay could not complete the request." });
      finish();
    }
  });
  port.onDisconnect.addListener(() => {
    if (!finished) { send({ type: "error", message: "Noveo Relay stopped during the request." }); finish(); }
  });
  port.postMessage({ type: "fetch", id, request });
}
