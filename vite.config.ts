import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import { SocksProxyAgent } from "socks-proxy-agent";
import { server as wisp } from "@mercuryworkshop/wisp-js/server";

// BrowserPod needs SharedArrayBuffer, so the page must be cross-origin isolated.
// vercel.json sends the same headers when this is deployed as static files.
const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

// Local model access through Tailscale Aperture: APERTURE_URL=https://<aperture host>
// (the ideasforchange tailnet's is https://aperture.my-tailnet.ts.net). The dev server
// forwards /aperture/* to it, so the page calls its own origin, Aperture sees this
// machine's tailnet identity, and no key is in the page. Tailnet names resolve only
// through Tailfuse's router, so the proxy goes through its SOCKS port
// (TAILFUSE_SOCKS, default the router's 127.0.0.1:43100; "off" to connect directly).
const aperture = process.env.APERTURE_URL?.replace(/\/+$/, "");
const socks = process.env.TAILFUSE_SOCKS ?? "socks5h://127.0.0.1:43100";

export default defineConfig({
  plugins: [
    {
      // The Wisp relay for src/net.ts (fetch with no CORS) and, later, the guest's network:
      // WebSocket upgrades on /wisp/ become TCP connections from this machine. Public
      // addresses only (no private or loopback IPs), TCP only.
      name: "wisp-relay",
      configureServer(server) {
        Object.assign(wisp.options, { allow_udp_streams: false, allow_private_ips: false, allow_loopback_ips: false });
        server.httpServer?.on("upgrade", (req, socket, head) => {
          if (req.url?.startsWith("/wisp/")) wisp.routeRequest(req, socket, head);
        });
      },
    },
    react(),
    tailwindcss(),
    {
      // Aperture refuses any request that carries a browser Origin ("cross-origin request
      // rejected"). The hop is on this machine, so drop what the browser added before the
      // proxy (which runs after plugin middlewares) forwards it.
      name: "aperture-strip-browser-headers",
      configureServer(server) {
        server.middlewares.use("/aperture", (req, _res, next) => {
          for (const h of ["origin", "referer", "cookie"]) delete req.headers[h];
          next();
        });
      },
    },
  ],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: {
    headers: isolation,
    port: 5173,
    strictPort: true,
    // The smoke tests' browser profile and the Linux disk images are not the factory's source.
    watch: { ignored: ["**/.smoke-profile/**", "**/.ui-profile/**", "**/.ui-shots/**"] },
    proxy: {
      ...(aperture
      ? {
          "/aperture": {
            target: aperture,
            changeOrigin: true,
            secure: true,
            rewrite: (p) => p.replace(/^\/aperture/, ""),
            agent: socks === "off" ? undefined : new SocksProxyAgent(socks),
          },
        }
      : {}),
    },
  },
  preview: { headers: isolation, port: 4173, strictPort: true },
  define: { __APERTURE__: JSON.stringify(Boolean(aperture)) },
  // libfx and unkernel find their .wasm next to their entry (`new URL(..., import.meta.url)`):
  // keep both out of the dependency pre-bundle so neither is moved away from it.
  optimizeDeps: { exclude: ["libfx", "unkernel"] },
  build: { target: "es2022" },
});
