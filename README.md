# Client factory (POC)

A software-factory lane for small work. You describe an app, and **fx** (Vercel Labs' agent harness, running as WebAssembly in the tab via `libfx/browser`) writes a Next.js App Router project onto a **Linux pod in the tab** ([BrowserPod](https://browserpod.io)). The side panel shows the app running for real, with **`next dev --turbopack`** hot-reloading each file the agent writes. The agent then checks its work by looking at the page and using it with a visible cursor.

```
┌─────────────────────────────── Chrome tab ───────────────────────────────┐      ┌──── this Mac ─────┐
│ chat ─▶ fx (libfx Wasm) ─tools─▶ BrowserPod pod: /home/user/app (OPFS)   │      │                   │
│            │      │                    │ every write is mirrored ──────────────▶ │ turbo runner:     │
│            │      └─ browser tool ─▶ agent cursor + DOM actions on panel │      │ next dev          │
│            ▼                                                             │      │  --turbopack      │
│   /aperture ──────────────────────────────────────────── dev server proxy ─────▶ │ Tailscale Aperture│
│ side panel <iframe /turbo>  ◀──────────────────────────── dev server proxy ──── │ (via Tailfuse)    │
└──────────────────────────────────────────────────────────────────────────┘      └───────────────────┘
```

## Run it

```sh
pnpm install
APERTURE_URL=https://aperture.my-tailnet.ts.net pnpm dev      # http://localhost:5173
```

Open it in Chrome and ask for an app. The pieces:

- **Models.** Model calls go to the ideasforchange tailnet's Aperture through Tailfuse's SOCKS router (`TAILFUSE_SOCKS`, default `127.0.0.1:43100`). Aperture identifies you by your tailnet identity, so no key is in the page. The picker offers Sonnet, Opus and Haiku 5.5 and Fable 5.2. Without `APERTURE_URL`, paste an AI Gateway key instead.
- **Turbo lane (default).** The dev server starts a native `next dev --turbopack` on `127.0.0.1:3100`, in `.runner/app`. The first start runs `npm install`. All of Next.js works there: async server components, server actions, route handlers, and hot reload. `TURBO=off` turns the runner off.
- **In-tab lane.** No runner needed: esbuild-wasm bundles the app in the page in about 100 ms and renders it client-side. It's what a static deploy (`pnpm build` plus `vercel.json`) gets.
- **Versions.** Each turn becomes v1, v2… in the panel (stored in IndexedDB). Click one to view it.
- **The pod.** On the first visit it installs only React, in a few seconds. Its disk persists in the browser.

## What the agent has

| Tool | What it does |
| --- | --- |
| `list_files`, `read_file`, `write_file`, `edit_file` | Work on the pod's disk. Writes are mirrored to the runner. |
| `check_preview` | Turbo lane: the page's HTTP status, server and build errors with code frames, Next's dev overlay text, browser runtime errors, and the rendered text. In-tab lane: the build errors, runtime errors and rendered text. |
| `browser` | `screenshot` returns an image of the panel and its interactive elements with x,y. `click`, `type`, `press`, `scroll`, `hover` and `goto` take a CSS selector, visible text, or `x,y`. All of them move the **agent cursor**: an arrow with an "F · what it's doing" badge, gliding on one arc with a small follow-through, after cua-driver's agent cursor. |
| `run` | bash in the pod (Node 22, git, curl). It's slow, so the prompt says to use it sparingly. |

The system prompt (`src/agent.ts`) is about 370 tokens: what runs where, what the panel supports in each lane, and the loop (write, `check_preview`, look and try it with `browser`, then refine). While the agent works, its cursor badge says what it's doing, and the chat lists each tool call.

## Checks (no model needed, except the last)

| Script | What it proves |
| --- | --- |
| `node scripts/smoke-turbo.mjs` | An async server component, a client component, a server action, a route handler and hot reload (233 ms, no page reload) through the runner. `check_preview` reports a server render error and a syntax error with code frames. |
| `node scripts/smoke-pilot.mjs` | `browser` takes a screenshot (≈570 ms), types, submits with Enter and clicks on a React page. It also saves a capture of the cursor mid-move. |
| `pnpm smoke` | The in-tab lane: a 170–220 ms write-to-render, hydration, CSS modules, `next/link`, error reports. |
| `node scripts/agent-dry.mjs` | A real agent turn, e.g. `PROMPT="A guestbook with a server action…"`. Measured: a server-action guestbook in 51 s, tested by the agent with its cursor (empty submit, two entries, ordering). |

## Why Turbopack runs beside the tab, not in it

Measured on 2026-12-12:

- **Turbopack only exists as native code.** Next.js ships it in `@next/swc-<platform>` binaries. Its Wasm compiler (`@next/swc-wasm-nodejs`) has no Turbopack, and Next says so when it starts in the pod.
- **Rspack's Wasm build doesn't fit in the pod.** Rspack is the other Rust bundler Next supports. Its `wasm32-wasi` binding reserves a fixed 2 GB of shared memory, and the pod caps Wasm memory at 256 MB. Next's own Rspack fork has no Wasm build at all.
- **x86 Linux in the browser doesn't help.** v86/LinuxOnTab and CheerpX emulate 32-bit x86, and Next has no 32-bit Linux binaries. It would mean the same Wasm fallback, plus emulation.
- **The real Linux-kernel-in-Wasm (next.linuxontab.com) has no real Node.** Its `node` is QuickJS.
- **Webpack inside the pod hangs on its first compile,** even with build workers off. JavaScript in the pod runs at native speed (a benchmark took 1,567 ms vs 1,652 ms on the Mac), and Next's Wasm SWC is fast there (24 ms per transform). The cause is unfound; the main thread appears blocked. That lane is hidden behind `?podnext`.

So the tab keeps the agent, the files and the UI, and the bundler runs natively next to it, on this machine, behind the same dev server as the Aperture proxy. A runner on a tailnet box would use the same `/__runner` protocol.

## Fixed along the way

- **libfx's tracing headers vs AI Gateway's CORS.** libfx sends `x-ai-trace-*` headers that the gateway's CORS rules reject. The page sends only the headers the gateway allows.
- **Aperture rejects browser `Origin` headers.** The dev server strips `Origin`, `Referer` and `Cookie` on `/aperture`, and reaches tailnet names through Tailfuse's SOCKS router.
- **libfx drops tool images on OpenAI-compatible providers.** Screenshots carry a marker, and the Aperture fetch inserts the image after the tool result (`apertureFetch`). The two newest are kept.
- **Server actions behind the proxy.** The proxy keeps `Host`, and `allowedOrigins` lists the factory's origin.
- **The runner.** One per process, so it survives Vite restarts. It binds `127.0.0.1` only (it was on the LAN), counts as ready only once it answers HTTP, kills its whole process group, clears a stale runner left on the port, and rewrites its config only when it changes. A `package.json` write restarts it only if the dependencies changed, and a full sync prunes files deleted in the pod.
- **BrowserPod's terminal output.** It arrives as a SharedArrayBuffer view, which `TextDecoder` refuses, so the bytes are copied first.
- **Cross-realm elements.** The pilot's element checks are realm-safe, since panel elements aren't `instanceof` the factory page's `Element`.
- **Small fixes.** A favicon (the console 404), a plain message when the pod's disk is open in another tab, and no more `npx` (its registry calls fail CORS in the pod).

## Limits

- **One active factory tab per runner.** Each tab's sync overwrites the runner's files, and a pod's disk opens in one tab only.
- **Chrome only in practice.** libfx needs WebAssembly JSPI.
- **`run` can't kill a command**, because BrowserPod has no kill API. Anything past 60 s is left running.
- **In-memory server state resets when the runner restarts.**
- **The cursor is modelled on cua-driver's description** (arrow, session badge, signature arc). I couldn't render cua-driver's real cursor here, because desktop capture isn't authorized for it.
- **Licence:** BrowserPod's Community Licence requires the visible "Powered by BrowserPod" credit (it's in the footer) and loading its runtime from their CDN.
