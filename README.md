# Client factory (POC)

A software-factory lane that runs entirely in a browser tab. You describe a small app, and **fx** (Vercel Labs' agent harness, as WebAssembly via `libfx/browser`) writes it as a Next.js App Router project onto a **Linux pod in the tab** ([BrowserPod](https://browserpod.io): Node 22, npm, git and bash on a Wasm kernel). The side panel shows the app live, rebuilt within about 200 ms of every file the agent writes. There is no backend. The only traffic that leaves the machine is the model calls (browser → AI Gateway) and the pod's first `npm install`.

```
┌──────────────────────────────────── one Chrome tab ────────────────────────────────────┐
│  chat ─▶ libfx (fx-core.wasm) ─tools─▶ BrowserPod: /home/user/app on an OPFS disk       │
│              │                          (read/write/edit files, bash, npm, curl)        │
│              ▼                                       │                                  │
│        AI Gateway (CORS)                             │ app files + node_modules         │
│                                                      ▼                                  │
│                         Instant lane: esbuild-wasm bundles them in the page (~100 ms)   │
│  side panel <iframe> ─▶ Service Worker ─┤                                               │
│                                         └ next dev lane: relay in pod ⇄ next dev :3000  │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

## Run it

```sh
pnpm install
pnpm dev            # http://localhost:5173 (COOP/COEP headers set in vite.config.ts)
```

**Models through Tailscale Aperture (no key):** start the dev server with your tailnet's Aperture, reached from this Mac through Tailfuse:

```sh
APERTURE_URL=https://<aperture-host>.my-tailnet.ts.net pnpm dev
```

The dev server forwards `/aperture/*` to Aperture, so Aperture sees this machine's tailnet identity. The page fills the model picker from Aperture's `/v1/models` and drives fx through libfx's OpenAI-compatible custom provider. No key is ever in the page.

**Or with an AI Gateway key:** open it in Chrome and paste an AI Gateway key in the top bar. The key stays in this browser's localStorage. Then ask for an app.

- **First visit:** the pod runs `npm install` for Next.js 16.4, React 19.2 and Wasm SWC, which takes about 55 s. The pod's disk persists in the browser, so later visits boot in about 1 s.
- **Each turn becomes a version** (v1, v2…, an idea borrowed from plannotator/artifact-server). Click one to view that version and click the latest to go back to live.
- `pnpm build` makes static files. `vercel.json` sends the isolation headers, so the build deploys to Vercel as a plain static site.

## Checks

| Script | What it proves |
| --- | --- |
| `pnpm smoke` | No model. Boots the pod in your Chrome and writes a page, a CSS module and a second route the way the agent's tools do. Then it checks that the panel shows them, that a click hydrates, that `next/link` navigates, and that `check_preview` reports a runtime error and a syntax error. |
| `node scripts/agent-dry.mjs` | One agent turn. With a dummy key it proves fx's Wasm engine loads and calls AI Gateway (expect a failed request). With `AI_GATEWAY_API_KEY` set, it runs a full build turn. |
| `node scripts/probe.mjs '<cmd>' …` | Runs shell commands in the pod, for debugging. |

Measured on 2026-12-12 (Chrome 159, M-series Mac):

| Step | Time |
| --- | --- |
| Pod boot, warm disk | ~1 s |
| `npm install` of the starter, first visit | 53 s |
| Instant lane: write → panel shows it | 170 ms (esbuild-wasm 100 ms over 15 files, React included) |
| `next dev --webpack` in the pod, first page | never: no progress after 10 min (`.next` stuck at 27 files) |

## Why two lanes

Real `next dev` runs in the pod: it prints "Ready in 653ms" with Wasm SWC (`NEXT_TEST_WASM=1`). But webpack's first compile of the starter page made no progress in 10 minutes on BrowserPod's Node, which is Node compiled to Wasm (`uname`: `4.0.0-cheerpos i386`). That's far too slow for "watch it come to life".

So the default **Instant** lane does what a Claude artifact does, at Next.js scale. The page reads the app's files and the real packages from the pod's `node_modules`, bundles them with esbuild-wasm at browser speed, and runs them as a client-rendered App Router app:

- It handles `app/**/page.jsx`, nested layouts, `[param]` and `[...rest]` segments, route groups and CSS modules.
- `next/link`, `next/navigation`, `next/image`, `next/dynamic` and `next/font` are shimmed.

The **next dev** lane is the real thing, for checking, and is one click away. The agent writes ordinary Next.js, so the same files run in either lane and outside the tab.

**What the Instant lane can't do:** server components that are `async`, server actions, route handlers, or anything that needs Node at request time. The agent is told so.

## Things found on the way

- **AI Gateway's CORS rejects libfx's tracing headers.** libfx 0.0.20 sends `x-ai-trace-id` and `x-ai-trace-kind`, which the gateway's preflight doesn't allow. `src/agent.ts` passes libfx a `fetch` that sends only the headers the gateway's CORS allows. Worth reporting upstream to vercel-labs/fx.
- **A bad key fails as a CORS error.** The gateway's 401 has no `Access-Control-Allow-Origin`, so the browser can only report "failed to fetch". The chat says so in plain words.
- **BrowserPod's terminal output is a view on a SharedArrayBuffer.** `TextDecoder` throws on it, so copy the bytes before decoding (`src/pod.ts`).
- **BrowserPod's built-in preview (Portals) goes through their cloud and needs an Edge key.** Here the preview stays local: a Service Worker catches `/instant` and `/preview`. For `/preview`, a relay in the pod long-polls a made-up origin, which the pod's fetch network hands to the page instead of the network.
- **next.linuxontab.com (a Linux kernel compiled to Wasm) can't run Next.js.** Its `node` is QuickJS, or `node-v8`, which evals in the page and has no fs/net. Its authors note that V8 can't target wasm32. BrowserPod is the Wasm option with real Node.
- **A pod's disk can be open in one tab only.** A second tab, or Chrome restoring a crashed session, fails with "Device already opened in another tab".

## Limits (POC)

- The key lives in the page. For a shared deployment, mint short-lived AI Gateway keys per user, or front the gateway with a small proxy (libfx's `gatewayChatUrl`).
- Chrome only in practice: libfx needs WebAssembly JSPI, and BrowserPod works best on Chromium.
- `run` can't kill a command, because BrowserPod has no kill API. Anything past 60 s is left running.
- Native npm packages don't run in the pod. That rules out Tailwind v4's oxide, sharp and Turbopack.
- Versions live in page memory only. Persisting them, and publishing a version as a static artifact (artifact-server's review link), is the obvious next step.
- **Licence:** BrowserPod's Community Licence requires the visible "Powered by BrowserPod" credit (it's in the footer) and loading its runtime from their CDN.

## Files

| File | Role |
| --- | --- |
| `src/agent.ts` | The fx agent and its tools: `list_files`, `read_file`, `write_file`, `edit_file`, `run`, `check_preview` |
| `src/pod.ts` | Boots BrowserPod, installs the starter, runs commands, starts `next dev` on demand |
| `src/instant.ts` | The esbuild-wasm bundler, the App Router entry and the `next/*` shims |
| `src/bridge.ts`, `public/preview-sw.js` | The Service Worker and the page ⇄ pod relay that keep the preview local |
| `src/template.ts` | The starter Next.js app and the in-pod relay |
| `src/main.ts` | The UI: chat, side panel, lanes, versions |
