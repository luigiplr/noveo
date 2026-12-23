// WebSockets from the panel to the guest's next dev. A Service Worker cannot carry a
// WebSocket, and Next's dev client needs one (HMR, and hydration waits for it), so the
// panel's pages get this class instead of the browser's: it opens a TCP stream into the
// guest over vsock (vm.connect) and speaks RFC 6455 over it. Other URLs keep the
// browser's own WebSocket.

type Sock = { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array>; close(): void | Promise<void> };
type Connect = (port: number) => Promise<Sock>;

const enc = new TextEncoder();
const dec = new TextDecoder();

function frame(opcode: number, payload: Uint8Array): Uint8Array {
  const len = payload.length;
  const head = len < 126 ? 2 : len < 65536 ? 4 : 10;
  const out = new Uint8Array(head + 4 + len);
  out[0] = 0x80 | opcode;
  if (len < 126) out[1] = 0x80 | len;
  else if (len < 65536) { out[1] = 0x80 | 126; out[2] = len >> 8; out[3] = len & 255; }
  else { out[1] = 0x80 | 127; new DataView(out.buffer).setBigUint64(2, BigInt(len)); }
  const mask = crypto.getRandomValues(new Uint8Array(4));
  out.set(mask, head);
  for (let i = 0; i < len; i++) out[head + 4 + i] = payload[i]! ^ mask[i & 3]!;
  return out;
}

/**
 * Paths Metro (an Expo project's dev server) answers at the root rather than under the base
 * path: its HMR socket is /hot. sw/bridge-sw.js has the same pattern for HTTP.
 */
export const METRO_ROOT = /^\/(node_modules|assets|_expo|\.expo)\/|^\/(symbolicate|hot|message|events|logs|open-stack-frame|status)$|\.(bundle|map)$/;

export function guestWebSocket(connect: Connect, port: number, base: string, root?: RegExp) {
  // `W` is the panel page's window: data and events must be its own (Next checks
  // `data instanceof ArrayBuffer` against the page's ArrayBuffer).
  return (Native: typeof WebSocket, W: Window & typeof globalThis = window) =>
    class GuestWebSocket extends W.EventTarget {
      static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
      CONNECTING = 0; OPEN = 1; CLOSING = 2; CLOSED = 3;
      readyState = 0;
      binaryType: BinaryType = "blob";
      bufferedAmount = 0;
      extensions = "";
      protocol = "";
      url: string;
      onopen: ((e: Event) => void) | null = null;
      onmessage: ((e: MessageEvent) => void) | null = null;
      onclose: ((e: CloseEvent) => void) | null = null;
      onerror: ((e: Event) => void) | null = null;
      #writer?: WritableStreamDefaultWriter<Uint8Array>;
      #sock?: Sock;
      #native?: WebSocket;
      /** The page went away: its realm's Event constructors with it, so nothing is told any more. */
      #dead = false;

      constructor(url: string | URL, protocols?: string | string[]) {
        super();
        const u = new URL(String(url), W.location.href);
        this.url = u.href;
        if (u.host !== W.location.host || !(u.pathname.startsWith(base) || root?.test(u.pathname))) {
          // Not the guest's: hand it to the browser.
          const ws = new Native(url, protocols);
          this.#native = ws;
          for (const t of ["open", "message", "close", "error"]) ws.addEventListener(t, (e) => { this.readyState = ws.readyState; this.#emit(t, e); });
          return;
        }
        // A frame navigated off the app (a project switch parks it) leaves its sockets behind.
        W.addEventListener("pagehide", () => {
          this.#dead = true;
          this.readyState = 3;
          try { void this.#sock?.close(); } catch {}
        }, { once: true });
        void this.#open(u.pathname + u.search, protocols === undefined ? [] : [protocols].flat());
      }

      #emit(type: string, e: Event) {
        if (this.#dead) return;
        const handler = (this as unknown as Record<string, ((ev: Event) => unknown) | null | undefined>)["on" + type];
        // Re-dispatch a fresh event of the same kind (an event can be dispatched once).
        const copy = "data" in e ? new W.MessageEvent(type, { data: (e as MessageEvent).data }) : "code" in e ? new W.CloseEvent(type, { code: (e as CloseEvent).code, reason: (e as CloseEvent).reason, wasClean: (e as CloseEvent).wasClean }) : new W.Event(type);
        handler?.call(this, copy);
        this.dispatchEvent(copy);
      }

      async #open(path: string, protocols: string[]) {
        try {
          const sock = (this.#sock = await connect(port));
          if (this.#dead) { void sock.close(); return; }
          this.#writer = sock.writable.getWriter();
          const key = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
          await this.#writer.write(enc.encode(
            // The guest's own address, not the page's: next dev's dev-origin check admits only
            // localhost, and the page may be served from any origin.
            `GET ${path} HTTP/1.1\r\nHost: localhost:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\nOrigin: http://localhost:${port}\r\n${
              // Vite's dev server takes no socket that doesn't ask for "vite-hmr".
              protocols.length ? `Sec-WebSocket-Protocol: ${protocols.join(", ")}\r\n` : ""}\r\n`,
          ));
          const reader = sock.readable.getReader();
          let buf = new Uint8Array(0);
          const more = async () => {
            const { value, done } = await reader.read();
            if (done) return false;
            const next = new Uint8Array(buf.length + value.length);
            next.set(buf); next.set(value, buf.length);
            buf = next;
            return true;
          };
          // The handshake's response head.
          for (;;) {
            const end = dec.decode(buf).indexOf("\r\n\r\n");
            if (end >= 0) {
              const head = dec.decode(buf.slice(0, end));
              if (!head.startsWith("HTTP/1.1 101")) throw new Error(`upgrade refused: ${head.split("\r\n")[0]}`);
              this.protocol = /^sec-websocket-protocol:\s*(.+?)\s*$/im.exec(head)?.[1] ?? "";
              buf = buf.slice(enc.encode(dec.decode(buf).slice(0, end + 4)).length);
              break;
            }
            if (!(await more())) throw new Error("closed during the handshake");
          }
          this.readyState = 1;
          this.#emit("open", new Event("open"));
          let parts: Uint8Array[] = [];
          let partOp = 0;
          for (;;) {
            while (buf.length < 2) if (!(await more())) return this.#closed(1006, "");
            let len = buf[1]! & 127, off = 2;
            if (len === 126) { while (buf.length < 4) if (!(await more())) return this.#closed(1006, ""); len = (buf[2]! << 8) | buf[3]!; off = 4; }
            else if (len === 127) { while (buf.length < 10) if (!(await more())) return this.#closed(1006, ""); len = Number(new DataView(buf.buffer, buf.byteOffset).getBigUint64(2)); off = 10; }
            while (buf.length < off + len) if (!(await more())) return this.#closed(1006, "");
            const fin = (buf[0]! & 0x80) !== 0, op = buf[0]! & 15;
            const payload = buf.slice(off, off + len);
            buf = buf.slice(off + len);
            if (op === 8) {
              const code = payload.length >= 2 ? (payload[0]! << 8) | payload[1]! : 1005;
              return this.#closed(code, dec.decode(payload.slice(2)), true);
            }
            if (op === 9) { await this.#writer.write(frame(10, payload)); continue; }
            if (op === 10) continue;
            if (op !== 0) partOp = op;
            parts.push(payload);
            if (!fin) continue;
            const total = parts.reduce((n, p) => n + p.length, 0);
            const all = new Uint8Array(total);
            let at = 0;
            for (const p of parts) { all.set(p, at); at += p.length; }
            parts = [];
            if (this.#dead) return;
            const data = partOp === 1 ? dec.decode(all) : this.binaryType === "arraybuffer" ? new W.Uint8Array(all).buffer : new W.Blob([new W.Uint8Array(all)]);
            this.#emit("message", new W.MessageEvent("message", { data }));
          }
        } catch (e) {
          if (this.#dead) return;
          this.#emit("error", new Event("error"));
          this.#closed(1006, String((e as Error).message ?? e));
        }
      }

      #closed(code: number, reason: string, wasClean = false) {
        if (this.readyState === 3) return;
        this.readyState = 3;
        try { void this.#sock?.close(); } catch {}
        this.#emit("close", new CloseEvent("close", { code, reason, wasClean }));
      }

      send(data: string | ArrayBufferLike | Blob | ArrayBufferView) {
        if (this.#native) return this.#native.send(data as string);
        if (this.readyState !== 1) throw new DOMException("WebSocket is not open", "InvalidStateError");
        if (typeof data === "string") void this.#writer!.write(frame(1, enc.encode(data)));
        // A Blob from either realm (instanceof would miss the page's).
        else if (!ArrayBuffer.isView(data) && typeof (data as Blob).arrayBuffer === "function") void (data as Blob).arrayBuffer().then((b: ArrayBuffer) => this.#writer!.write(frame(2, new Uint8Array(b))));
        else void this.#writer!.write(frame(2, ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data as ArrayBuffer)));
      }

      close(code = 1000, reason = "") {
        if (this.#native) return this.#native.close(code, reason);
        if (this.readyState >= 2) return;
        this.readyState = 2;
        const r = enc.encode(reason);
        const p = new Uint8Array(2 + r.length);
        p[0] = code >> 8; p[1] = code & 255; p.set(r, 2);
        void this.#writer?.write(frame(8, p)).finally(() => this.#closed(code, reason, true));
      }
    };
}

/**
 * The script the panel's HTML gets first, so Next's client sees the guest WebSocket. It also
 * marks the page as one that came through the bridge (src/ui/previewDoctor.ts looks for it).
 */
export const WS_SHIM = `<script>window.__v0idBridged=1;try{if(parent.__factoryWS)window.WebSocket=parent.__factoryWS(window.WebSocket,window)}catch(e){}</script>`;
