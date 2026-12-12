# Client factory (POC)

A software-factory lane that runs entirely in the browser tab: describe a small app, and **fx** (Vercel Labs' agent harness, as WebAssembly via `libfx/browser`) builds it into a Next.js project on a **Linux pod in the tab** ([BrowserPod](https://browserpod.io)). The side panel shows `next dev`'s output live. There is no backend: the only traffic leaving the machine is model calls (browser → AI Gateway) and the pod's first `npm install`.

```
┌────────────────────────────── one Chrome tab ───────────────────────────────┐
│  chat ── libfx (fx-core.wasm) ──tools──▶ BrowserPod (Linux, Node 22, bash)   │
│              │                              /home/user/app  (OPFS disk)     │
│              │                              next dev --webpack :3000        │
│              │                              relay.mjs ──poll──┐             │
│              ▼                                                ▼             │
│        AI Gateway (CORS)       page bridge ◀── pod fetch network (in-tab)   │
│                                     ▲                                       │
│  side panel <iframe /preview> ──▶ Service Worker                            │
└─────────────────────────────────────────────────────────────────────────────┘
```

## Run it

```sh
pnpm install
pnpm dev            # http://localhost:5173 (COOP/COEP set by vite.config.ts)
```

Open it in Chrome, paste an AI Gateway key in the top bar (kept in this browser's localStorage only), and ask for an app.

- **First visit:** the pod installs Next.js 16 (Wasm SWC) into its disk. After that, the disk persists in the browser (OPFS), so later visits skip the install.
- `pnpm smoke [--headed]` runs a no-model check in your Chrome: boot, `next dev`, a file write, the preview showing it, a click hydrating. It prints timings.
- `pnpm build` gives static files. `vercel.json` sends the isolation headers, so the build deploys to Vercel as a static site.

## How the pieces fit

| Piece | File | Notes |
| --- | --- | --- |
| Agent | `src/agent.ts` | `createFxAgent` from `libfx/browser`, sessions in memory. Its tools are `list_files`, `read_file`, `write_file`, `edit_file` and `run`, and all of them act on the pod. |
| Linux | `src/pod.ts` | `BrowserPod.boot` on a **fetch network** (no BrowserPod key). It writes the starter app, runs `npm install --omit=optional`, then starts `next dev --webpack` with `NEXT_TEST_WASM=1`. |
| Local preview | `public/preview-sw.js`, `src/bridge.ts`, relay in `src/template.ts` | BrowserPod's own preview (Portals) goes through their cloud and needs a key. Here a Service Worker catches `/preview/*`, the page queues the request, and a relay in the pod long-polls a fake origin that the pod's fetch network hands to the page. The relay then fetches `localhost:3000`. |
| Starter app | `src/template.ts` | Next 16.4 App Router in JSX, with `basePath: "/preview"`. |

## Known limits (POC)

- **No HMR socket:** the bridge carries HTTP only, so the panel reloads after each file write instead of hot-swapping.
- **The key is in the page.** That's fine for a local POC. For a shared deployment, mint short-lived AI Gateway keys per user, or front the gateway with a tiny proxy (libfx's `gatewayChatUrl`).
- **Chrome only in practice:** libfx needs WebAssembly JSPI, and BrowserPod works best on Chromium.
- **`run` can't kill a command:** BrowserPod has no kill API, so a command that runs past 60 s is left running in the background.
- **Native npm packages don't run in the pod.** That rules out Tailwind v4's oxide, sharp and Turbopack. The agent is told so.
- **Licence:** BrowserPod's Community Licence requires the visible "Powered by BrowserPod" credit (it's in the footer) and loading its runtime from their CDN.
