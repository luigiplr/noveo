# Noveo: notes for agents

Start with `README.md` (its table says where each part lives), then the code and tests for the area you are changing. The repo is a pnpm workspace run by Turborepo: `pnpm typecheck` and `pnpm test` at the root run every package's own, `pnpm lint` is oxlint over the whole tree, and the web app's scripts (`pnpm dev`, `pnpm build`, `pnpm deploy`, `pnpm e2e`, `pnpm disk:bake`…) work from the root as before. Code two apps share goes in a package under `packages/`, never a relative import from one app into another. This repo is open source: write every change as if a stranger will read it.

## Product rules

- **The agent, files, Linux (unkernel) and Next.js with Turbopack run in the browser.** An optional, user-installed Rust companion may answer a paired loopback relay for CORS-blocked requests.
- **The free version is fully featured and never asks anyone to sign up.** Every feature works with no account, on the visitor's own keys, sign-ins and hosts. Paid plans sell conveniences only: Noveo credits (models without your own key) and Noveo hosting. Never put a feature behind sign-in or payment.
- **WordPress runs in the browser too, from its own origin.** `apps/wp-host` (GPL-2.0-or-later, it bundles WordPress Playground) is static files on wp.noveo.dev: PHP and WordPress in a Web Worker, each project's site in that origin's OPFS. Noveo talks to it only by origin-checked `postMessage` (`packages/wp-protocol`); keep GPL code out of Noveo's own bundle. A linked live site (the Noveo Connect plugin, `apps/wp-plugin/noveo-connect`) is reached straight from the browser.
- **The `/turn` route is stateless** (`apps/web/worker/turn.ts`): short-lived Cloudflare TURN credentials for shared sessions that can't connect directly. It sees no session data, which stays end-to-end encrypted between browsers.
- **Say only what is true.** Copy about privacy, data and billing matches what the code does. A paired local companion relays a blocked call from the visitor's own network, never through our infrastructure; the pairing key stays in the app and, non-extractable, in this browser's IndexedDB, and is never sent after pairing.
- **The network is the browser's own `fetch` first** (`netFetch`, `apps/web/src/net.ts`). Test each endpoint. Only a CORS failure falls back to the paired loopback companion. Its server must bind loopback, allow only Noveo's origins (noveo.dev, and vøid.dev and v0id.build, which redirect to it), take only requests signed with a paired key (`apps/relay/src-tauri/src/pairing.rs`: per-browser keys, fresh and never replayed), recheck redirects, and never log credentials. Like the guest's Wisp server it may reach any host by the user's choice, including their LAN, tailnet and machine. Never run an unauthenticated relay.
- **The guest's network may reach private addresses.** Linux in the tab gets the network through the page (`apps/web/src/guestNet.ts`, `apps/web/src/guestFetch.ts`) or the Relay's Wisp server (`apps/relay/src-tauri/src/wisp.rs`). Both reach the visitor's local network and their own machine, by the user's choice. Every other guard holds: only this tab's Linux can use the page's half, `credentials: "omit"`, the browser checks redirects, the Wisp server takes Noveo's origins and the pairing token, and nothing logs content. Loopback stays in the guest's `NO_PROXY`, so local traffic inside Linux stays local.
- **Experimental sign-ins need informed consent.** An unofficial provider flow stays opt-in and is never the default. Before it starts, tell the visitor whose OAuth client it uses, that the provider may revoke the token or suspend their account, and that they accept responsibility and liability for using it. The warning must name the risk; a generic disclaimer is not enough. One exception, by the owner's choice: Vercel's sign-in (`apps/web/src/deploy/vercelSignIn.ts`) starts without the warning, and a pasted token stays the default there.

## Code rules

- **Off the shelf before home-rolled.** Use a maintained library for anything non-trivial: shadcn/Radix and cmdk for UI, sonner for toasts, assistant-ui for chat, xterm addons, @tanstack/react-virtual for long lists, oauth4webapi for OAuth, Octokit for GitHub, fflate, @mozilla/readability + turndown, simple-icons, three's `examples/jsm` helpers. Write custom code only where no browser-capable library fits, and say why in a comment.
- **Pin exact versions, at least two weeks old.** No ranges, no `latest`.
- **Bump `apps/extension`'s version with every change to it.** Hand-installed copies learn of an update only from a higher version (`/extension/version.json`).
- **No secrets in the repo.** Tokens live in 1Password and env vars. Local files that hold them (`terraform.tfvars`, `.env*`) are gitignored. Visitors' keys and tokens stay in their browser (IndexedDB), are never logged, and are never written to the guest disk.
- **Keep the tree importable between edits.** Several agents often work here at once against one dev server. Create a module before importing it, re-read a file right before editing it, keep edits to shared files (`App.tsx`, `factory.ts`, `agent.ts`) small, and put new logic in new files.
- **`pnpm lint` stays at zero errors.** It's oxlint with type information (`.oxlintrc.json`), and takes a couple of seconds. Fix what it flags; a `// oxlint-disable-next-line rule -- reason` is for a real exception, with the reason. The React Compiler is on, so its rules (`react/purity`, `react/immutability`, `react/refs`…) matter: a component that breaks one silently stays unoptimized. Names starting with `use` are hooks; don't give a plain function one.
- **CI runs `pnpm lint`, `pnpm knip`, `pnpm typecheck` and `pnpm test`** on every push to main (`.github/workflows/ci.yml`). `pnpm knip` (`knip.jsonc`) fails on a file, export or dependency nothing uses: delete it, or drop the `export` if only its own file uses it. TypeScript has `noUncheckedIndexedAccess` on: guard an index that can miss, and use `!` only where the bounds prove it's there. `pnpm format` (oxfmt, `.oxfmtrc.json`) is set up but the repo isn't formatted with it yet: don't run it over files you aren't changing.
- **`pnpm e2e` drives the app's core flows in real Chrome** (`apps/web/e2e/`, Playwright): boot, editor, preview, terminal, versions, projects, settings, publish, moving a project between tabs, and a hidden tab resting. It needs a dev server (`pnpm dev:port`) and boots Linux in the tab, so it's heavy: one worker, run it before a change to those flows lands, not in a loop. A spec leaves the shared tab as it found it.
- **The agent's system prompt stays lean** (`apps/web/src/agent.ts`, a few hundred tokens). Add a line only when it changes behaviour, and put detail in tool descriptions or the starter's `AGENTS.md`.
- **Infrastructure is code.** Cloudflare (zones, Workers, R2, domains) is managed by Terraform in `infra/`. A console change that isn't in Terraform is a bug waiting for the next apply.

## UI rules

- **Build from the design system (`apps/web/DESIGN.md`).** Color comes from tokens and sizes from the type scale. Use shadcn first (`Button`, `Field`, `Badge`, `Item`, `Empty`, `Skeleton`…), then the app components built on it (`Segmented`, `SecretInput`, `Tile`, `StatusDot`, `PageHeader`). Don't restyle a native element or write a new copy. Style with Tailwind classes and component variants. Custom CSS in `style.css` is only for what classes can't express, like keyframes, xterm and rendered markdown.
- **Grow it when a pattern repeats, not before.** When the same piece shows up a third time, check the shadcn registry first, then build it in `apps/web/src/components/ui` from shadcn parts and switch the existing copies to it. A one-off can stay local. Keep shadcn files close to upstream: change sizes and tones to fit the system, and leave a one-line comment at the top saying what changed.
- **Keep `apps/web/DESIGN.md` true.** A change to a token, the type scale or a shared component updates `apps/web/DESIGN.md` in the same change. `pnpm test` (`apps/web/scripts/design-system.test.mjs`) fails on drift and on a token or component file that `apps/web/DESIGN.md` doesn't mention. Fix the code rather than the check. Loosen a rule only for a real exception, and add the reason beside it.
- **Copy is short and human.** Run every user-facing string through the humanizer (no AI tells). Labels are a few words, with no explanations in parentheses or after colons. Don't over-explain or show tech detail a visitor doesn't need.
- **Polish is the bar.** shadcn components, a consistent type scale, light and dark, and 400 px widths all have to look finished. No layout jumps, no flashes between states, and nothing animating behind text.
- **Three.js scenes share one WebGL context per surface,** load `three` lazily, cap DPR at 2, pause when hidden, dispose when done, and give reduced-motion users a still frame and a non-WebGL fallback.
- **Check in a real browser.** Use headless Chrome via playwright-core (`channel: "chrome"`, a fresh profile, `?intro=0` to skip the welcome) with screenshots at 1440 and 400, light and dark. Look at them before you call something done. A passing typecheck is not a visual check.

## Running it

```sh
mise install                # Node and portless (mise.toml)
pnpm install
APERTURE_URL=… pnpm dev     # https://noveo.localhost/app through portless (the landing page is at /)
pnpm dev:port               # the same on http://localhost:5173, for scripts and checks
pnpm lab                    # unkernel lab at https://lab.noveo.localhost
```

A checkout from before the move into `apps/` and `packages/` keeps its disk images, `.env.local` and profiles at the old paths: `pnpm migrate:local` moves them.

Local dev servers are named `<name>.noveo.localhost` by portless, never a new port. A new origin
that the page, the WordPress host, the Relay or the extension must trust goes in their allowlists
next to `https://noveo.localhost`.

E2E spends no tokens: the fixture (`apps/web/e2e/fixtures.ts`) sends every model call to a scripted model the dev server answers (`apps/web/e2e/mockModel.ts`). A chat message drives it with `[e2e] call <tool> <json>` lines.

**Build and deploy only through `pnpm build` and `pnpm deploy`** (`apps/web/scripts/deploy.mjs`), never `vite build` or `wrangler deploy` directly. Agents share `apps/web/dist/`, and a second build empties it under a running build or upload. The script holds `.build.lock` while it builds (another build waits for it), then deploys from a private copy of `dist/`. Deploying needs Cloudflare credentials for account `265acb62…` (its id is in `apps/web/wrangler.jsonc`): `CLOUDFLARE_API_TOKEN` in the environment, or a Wrangler login that reaches it. On Luigi's Mac that login is kept apart from the default one (which is another account's): deploy with `XDG_CONFIG_HOME=~/.config/wrangler-v0id pnpm deploy`.
