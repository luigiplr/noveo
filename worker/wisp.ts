// A Wisp v1 relay on Cloudflare Workers: the page's libcurl (src/net.ts) and, later, the
// guest Linux's network open TCP streams through one WebSocket, and each stream becomes an
// outbound socket from the Worker (cloudflare:sockets). TLS stays end to end in the client.
//
// Wisp v1 (https://github.com/MercuryWorkshop/wisp-protocol): every WebSocket message is a
// packet [type u8][stream id u32 LE][payload]:
//   0x01 CONNECT  [stream type u8: 1 TCP][port u16 LE][hostname utf-8]
//   0x02 DATA     bytes
//   0x03 CONTINUE [buffer remaining u32 LE]   (flow control, server → client)
//   0x04 CLOSE    [reason u8]
// The server opens with CONTINUE on stream 0 announcing each stream's buffer size.
//
// Limits, so this is not an open proxy: TCP only, ports 80 and 443 only, a cap on streams per
// connection and on bytes, and an idle timeout. Workers cannot reach private networks.
import { connect } from "cloudflare:sockets";

const T_CONNECT = 0x01, T_DATA = 0x02, T_CONTINUE = 0x03, T_CLOSE = 0x04;
const BUFFER = 128; // packets a stream may send before it must wait for CONTINUE
const MAX_STREAMS = 32;
const MAX_BYTES = 256 * 2 ** 20; // per WebSocket connection, both directions
const IDLE_MS = 120_000;
const ALLOWED_PORTS = new Set([80, 443]);

const CLOSE_VOLUNTARY = 0x02, CLOSE_NETWORK = 0x03, CLOSE_BLOCKED = 0x48, CLOSE_UNREACHABLE = 0x42, CLOSE_LIMIT = 0x49;

function packet(type: number, id: number, payload: Uint8Array) {
  const out = new Uint8Array(5 + payload.length);
  out[0] = type;
  new DataView(out.buffer).setUint32(1, id, true);
  out.set(payload, 5);
  return out;
}
const u32 = (n: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b; };

/** Answers a WebSocket upgrade on /wisp/ with the relay. */
export function wispRelay(request: Request): Response {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return new Response("Wisp relay: WebSocket only", { status: 426 });
  const pair = new WebSocketPair();
  const [client, ws] = [pair[0], pair[1]];
  ws.accept();

  type Stream = { writer: WritableStreamDefaultWriter<Uint8Array>; socket: Socket; received: number };
  const streams = new Map<number, Stream>();
  let bytes = 0;
  let idle: ReturnType<typeof setTimeout>;
  const touch = () => { clearTimeout(idle); idle = setTimeout(() => ws.close(1000, "idle"), IDLE_MS); };
  const send = (p: Uint8Array) => { try { ws.send(p); } catch {} };
  const close = (id: number, reason: number) => {
    const s = streams.get(id);
    if (s) { streams.delete(id); try { s.socket.close(); } catch {} }
    send(packet(T_CLOSE, id, new Uint8Array([reason])));
  };

  touch();
  send(packet(T_CONTINUE, 0, u32(BUFFER)));

  // Messages are handled one at a time, in order (a stream's DATA must follow its CONNECT).
  // workerd hands a binary frame over as a Blob, not an ArrayBuffer.
  let inbox = Promise.resolve();
  ws.addEventListener("message", (ev) => {
    inbox = inbox.then(() => onMessage(ev.data as string | ArrayBuffer | Blob)).catch(() => {});
  });
  const onMessage = async (raw: string | ArrayBuffer | Blob) => {
    touch();
    const data =
      typeof raw === "string" ? new TextEncoder().encode(raw)
      : raw instanceof ArrayBuffer ? new Uint8Array(raw)
      : new Uint8Array(await raw.arrayBuffer());
    if (data.length < 5) return;
    const type = data[0];
    const id = new DataView(data.buffer, data.byteOffset).getUint32(1, true);
    const payload = data.subarray(5);
    bytes += payload.length;
    if (bytes > MAX_BYTES) return ws.close(1008, "byte limit");

    if (type === T_CONNECT) {
      const view = new DataView(payload.buffer, payload.byteOffset);
      const kind = payload[0];
      const port = view.getUint16(1, true);
      const hostname = new TextDecoder().decode(payload.subarray(3));
      if (kind !== 1 || !ALLOWED_PORTS.has(port) || !hostname) return close(id, CLOSE_BLOCKED);
      if (streams.size >= MAX_STREAMS) return close(id, CLOSE_LIMIT);
      let socket: Socket;
      try {
        socket = connect({ hostname, port }, { secureTransport: "off", allowHalfOpen: false });
      } catch {
        return close(id, CLOSE_UNREACHABLE);
      }
      const stream: Stream = { writer: socket.writable.getWriter(), socket, received: 0 };
      streams.set(id, stream);
      // The remote's bytes back to the client, as DATA packets.
      (async () => {
        try {
          const reader = socket.readable.getReader();
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            bytes += value.length;
            if (bytes > MAX_BYTES) return ws.close(1008, "byte limit");
            send(packet(T_DATA, id, value));
            touch();
          }
          if (streams.has(id)) close(id, CLOSE_VOLUNTARY);
        } catch {
          if (streams.has(id)) close(id, CLOSE_NETWORK);
        }
      })();
      return;
    }

    const stream = streams.get(id);
    if (!stream) return;
    if (type === T_DATA) {
      try {
        await stream.writer.write(payload);
      } catch {
        return close(id, CLOSE_NETWORK);
      }
      // Grant the client more room once it has used half its buffer.
      if (++stream.received >= BUFFER / 2) {
        stream.received = 0;
        send(packet(T_CONTINUE, id, u32(BUFFER)));
      }
    } else if (type === T_CLOSE) {
      streams.delete(id);
      try { stream.socket.close(); } catch {}
    }
  };
  const shutdown = () => { for (const s of streams.values()) try { s.socket.close(); } catch {} streams.clear(); clearTimeout(idle); };
  ws.addEventListener("close", shutdown);
  ws.addEventListener("error", shutdown);

  return new Response(null, { status: 101, webSocket: client });
}
