// The preview's WebSocket (src/guestws.ts) against a real Vite dev server: Vite answers only a
// socket that asks for "vite-hmr", so without it no Vite, Astro or SvelteKit page hot-reloads.
import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { Duplex } from "node:stream";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { guestWebSocket } from "../src/guestws.ts";

/** A TCP connection as the web streams vm.connect gives. */
const connect = (port) => new Promise((resolve, reject) => {
  const s = net.connect(port, "127.0.0.1", () => resolve({ ...Duplex.toWeb(s), close: () => void s.destroy() }));
  s.once("error", reject);
});
const page = () => Object.assign(Object.create(globalThis), { location: new URL("http://noveo.test/preview/"), addEventListener() {} });

test("a Vite page's socket opens and hears of an edit", async () => {
  const root = await mkdtemp(join(tmpdir(), "guest-ws-"));
  await writeFile(join(root, "index.html"), "<h1>one</h1>");
  const vite = await createServer({ root, base: "/preview/", configFile: false, logLevel: "silent", server: { host: "127.0.0.1", port: 0 } });
  let ws;
  try {
    await vite.listen();
    const { port } = vite.httpServer.address();
    const GuestWebSocket = guestWebSocket(connect, port, "/preview")(class { constructor() { throw new Error("went to the browser's own"); } }, page());
    ws = new GuestWebSocket(`ws://noveo.test/preview/?token=${vite.config.webSocketToken}`, "vite-hmr");
    const heard = [];
    await new Promise((resolve, reject) => {
      // Vite leaves a socket it won't take hanging, so the wait has to end by itself.
      setTimeout(() => reject(new Error("Vite never answered")), 5000).unref();
      ws.addEventListener("close", (e) => reject(new Error(`closed: ${e.reason}`)));
      ws.addEventListener("message", (e) => {
        const m = JSON.parse(e.data);
        heard.push(m.type);
        if (m.type === "connected") vite.ws.send({ type: "full-reload" });
        if (m.type === "full-reload") resolve();
      });
    });
    assert.equal(ws.protocol, "vite-hmr");
    assert.deepEqual(heard, ["connected", "full-reload"]);
  } finally {
    ws?.close();
    await vite.close();
    await rm(root, { recursive: true, force: true });
  }
});
