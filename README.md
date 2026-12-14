<p align="center">
  <a href="https://noveo.dev"><img src="public/noveo-mark.png" width="96" height="96" alt="Noveo"></a>
</p>

<h1 align="center">Noveo</h1>

<p align="center">
  Describe an app and watch it run.<br>
  An AI agent builds a real Next.js app or WordPress site, inside your browser tab.
</p>

<p align="center">
  <a href="https://noveo.dev"><strong>noveo.dev</strong></a>
  &nbsp;·&nbsp;
  <a href="#run-it-locally">Run it locally</a>
  &nbsp;·&nbsp;
  <a href="LICENSE">Apache-2.0</a>
</p>

---

Open [noveo.dev](https://noveo.dev), say what you want, and an agent writes a Next.js app (Turbopack, Tailwind, pnpm) and runs it with `next dev`. Or pick WordPress, Vite + React, Astro, SvelteKit, Nuxt, React Router or plain HTML. The live preview sits beside the chat. There's nothing to sign up for and no server doing the work. Everything runs in the tab.

## Why it's different

- **Linux in the tab.** A Linux kernel compiled to WebAssembly ([unkernel](https://github.com/pithings/unkernel)) runs Node and `next dev --turbopack`. The agent is [fx](https://fx.sh) (Vercel Labs), also running as WebAssembly, through `libfx/browser`.
- **WordPress in the tab.** [WordPress Playground](https://wordpress.github.io/wordpress-playground/) runs PHP and WordPress as WebAssembly on their own origin (wp.noveo.dev): build a plugin or a theme, start a site, restore a backup, or pull a copy of your live site and push changes back.
- **It checks its own work.** TypeScript 7 ([tsrs](https://github.com/oxc-project/tsrs)) type-checks the project as WebAssembly in the page, and oxlint lints it. When an app needs a database it gets Postgres ([PGlite](https://pglite.dev)) on Linux in the tab.
- **Build together.** Share a session and others join live, with the project and its chat kept in step by [Yjs](https://yjs.dev) over an end-to-end encrypted peer link.
- **Your data stays in your browser.** Code, chats and keys stay in your browser. Model calls go straight from your tab to the provider you pick. The site itself is static files on Cloudflare.
- **Bring your own model.** Noveo sells no AI credits. Sign in with ChatGPT, Anthropic (experimental), OpenRouter, Hugging Face, Pollinations or EUrouter. Or paste a key for OpenAI, Anthropic, Gemini, Kimi, xAI, Groq, Mistral, DeepSeek, OpenRouter, AI Gateway or any OpenAI-compatible server.
- **Fast starts.** A warmed memory snapshot gets Next.js up in seconds.

## What's in it

| | |
|---|---|
| **Chat** | assistant-ui, sharing one conversation with the real **fx terminal**, synced at the end of each turn |
| **Preview** | The running app, with DevTools. Select an element and your next message carries its source location and a crop of it. The design panel changes its text, type, colours, spacing, size, border, layout and image straight in the source, with no model call; double-click its text to change it in place. Errors get a Fix it button |
| **Comments** | Press C on the preview and click a spot to pin a note there, like Figma's comments. Reply, resolve, or hand one (or every open one on the page) to the agent. Kept per project in this browser; in a shared session everyone sees them live |
| **Linux** | A shell in the guest |
| **Files** | A Monaco editor over the project |
| **Agent tools** | Files, a guest shell, a browser driver with a visible cursor (screenshots, clicks, typing), `check_preview`, `diagnostics` (tsc, ESLint, next dev and console errors, with a bounded fix-it pass after each turn), `diff_since`, `restore`, `get_selection`, `db_schema`, `db_query` and `migrate` (a local Postgres, PGlite with Drizzle, installed on first use), `generate_image` (with your own OpenAI or xAI key), `download_image` (preferred for images up to 20 MiB: saves locally, with extension/Relay fallback for hotlink blocks), `/preview-image?url=…` (a session-only same-origin proxy for massive images, up to 100 MiB), `design_review` (a reviewer with vision looks at the page at 400 and 1440 px, light and dark), `audit_page` (axe-core accessibility checks and timing numbers), `web_fetch`, `web_search`, and `search_docs` (bundled Next.js, React, shadcn/ui, Radix, Drizzle, Supabase and Tailwind docs) |
| **History** | Each project is a git repository: every agent turn is a commit, and the agent can diff and restore |
| **Secrets** | When the app needs an API key, the agent asks for it in a masked field. It's kept per project in this browser and given to the app as `.env.local` only while it runs: never in the project's files, commits or downloads, and never shown to the model |
| **Connections** | Add your own MCP servers in Settings (an address, plus a token or a sign-in) and the agent can use their tools. The tab calls them directly; the list and tokens stay in this browser |
| **Packages** | Extensions, skills, templates, prompts and themes from npm and GitHub, browsed from the top bar. Each install shows what it may do and asks first; an update that asks for more waits for a yes. Extensions run in their own sandbox, can add a pane beside the preview, a host to Publish or a project type, and ask for a key in the chat. Settings › Packages turns each package and each of its parts on or off |
| **Projects** | Saved across reloads. Import from a folder or a GitHub repo, push to GitHub, download as a .zip, or deploy to Vercel (Cloudflare and Railway through the extension or Noveo Relay). Keep in sync redeploys after each change, and a deploy sends the project's secrets (Supabase's keys, the live site's `DATABASE_URL`) as the host's environment variables, kept in this browser |

The right-hand panes can pop out into their own windows.

## Run it locally

```sh
git clone https://github.com/luigiplr/noveo && cd noveo
mise install      # Node and portless, pinned in mise.toml
pnpm install
pnpm disk:bake    # builds the Linux image into public/unk/ (takes a while)
pnpm dev          # https://noveo.localhost (the landing page; the app is at /app)
```

Dev servers get stable `.localhost` names from [portless](https://portless.sh) instead of ports:
`https://noveo.localhost` for the app, `https://wp.noveo.localhost` for the WordPress host
(`pnpm --filter @noveo/wp-host dev`) and `https://lab.noveo.localhost` for `pnpm lab`. The first run
asks for your password once, to trust portless's local certificate and listen on port 443.
`pnpm dev:port` is the plain `vite dev` on http://localhost:5173, for scripts and when portless
isn't installed.

Open it in Chrome, which supports WebAssembly JSPI (Noveo needs it), and add a model in Settings.

- **Tailscale [Aperture](https://tailscale.com/kb/aperture):** `APERTURE_URL=https://aperture.<your-tailnet>.ts.net pnpm dev` sends model calls through your tailnet, with no key in the page. Put the line `APERTURE_URL=…` in `.env.local` (gitignored) and a plain `pnpm dev` uses it.
- **Welcome screen:** `?intro=1` replays it, `?intro=0` skips it, and ⌘⇧U replays it in dev.

## Getting past CORS: the Noveo Network extension, or Noveo Relay

Some sites block browser requests with CORS. The browser tries direct first. When a site blocks a call, Noveo uses the **Noveo Network** browser extension if it's installed, and otherwise **Noveo Relay**, the desktop app below. Either way, the request goes from your own browser or computer, never through our servers.

### Noveo Network (browser extension)

`apps/extension` is a [WXT](https://wxt.dev) extension: one source for Chrome, Edge, Brave and Arc (Manifest V3), Firefox and Safari. Its content script runs only on Noveo's pages and passes the page's requests to the extension's background, which can fetch any site without a CORS check and streams the response back. It sends no cookies, and like the Relay it refuses addresses on your computer or local network. The page and the extension share their message format through `packages/protocol`.

```sh
pnpm extension         # run it in a fresh Chrome with live reload
pnpm extension:build   # apps/extension/.output/{chrome-mv3,firefox-mv2}
pnpm extension:zip     # store-ready zips
```

Until it's in the stores, power users can install it by hand from the dialog Noveo shows when a site blocks the tab. It offers the zips, a one-line installer, and a prompt to paste into a coding agent:

```sh
curl -fsSL https://noveo.dev/extension/install.sh | sh              # Chrome, Edge, Brave, Arc, Vivaldi
curl -fsSL https://noveo.dev/extension/install.sh | sh -s -- firefox
```

The script (`apps/extension/install.sh`) unpacks the build to `~/Downloads/noveo-network-extension`, copies the folder's path and opens the browser's extensions page. Browsers never let a script add an extension on its own, so you still click Load unpacked. A copy installed this way checks noveo.dev every few hours and shows a badge when a newer version is out; run the script again and it reloads itself into the new one.

To try a local build, open `chrome://extensions`, turn on Developer mode and load `apps/extension/.output/chrome-mv3`.

Safari takes extensions inside a small Mac app. `apps/extension/safari/` is that app's Xcode project, made by Apple's `safari-web-extension-converter` from WXT's Safari build, which it references in place. `pnpm extension:safari` (needs Xcode) rebuilds both and leaves an unsigned `Noveo Network.app` in `apps/extension/safari/build/`. To try it, open the app once, turn on Safari → Settings → Advanced → Show features for web developers, then Develop → Allow Unsigned Extensions, and enable Noveo Network in Safari's Extensions settings. Shipping it to other people needs it signed with a Developer ID (or the App Store).

### Noveo Relay for Mac, Windows and Linux

**Noveo Relay** is a small Rust/Tauri app that lives only in the Mac menu bar or Windows/Linux tray. It has no window. Its menu copies the pairing token, starts or stops the relay, and quits. A Noveo page pairs with it on its own once it's running: `GET /pair` gives a key of its own only to a request whose Origin is one of Noveo's, which a web page can't forge; the page keeps it as a non-extractable WebCrypto key. Pasting the token in Settings → Network still works. Every other route takes only Noveo's origins and requests signed with that key (HMAC over the method, path, body, time and a one-time nonce, so a captured request can't be replayed); the key itself is never sent again. It reaches any host, your own network and tailnet included, rechecks redirects, and streams responses. Requests go from your computer to the target, never through our infrastructure.

The Relay also gives Linux in the tab real sockets. A Wisp server on `127.0.0.1:47833` takes the same origins and token. Once Relay is paired it becomes the session's default network: model calls, agent tools and Linux HTTP use it immediately, and the next Linux start routes every guest socket through Wisp. The Network settings can restart Linux without wiping its disk to apply that socket route. Unlike the HTTP relay, Wisp can reach your local network and this computer, so Linux can talk to services there. Disconnecting Relay restores direct-first networking.

```sh
pnpm desktop        # run the tray app
pnpm desktop:build  # build the Mac app; the GitHub workflow builds Mac, Windows and Linux
```

`.github/workflows/desktop.yml` publishes the downloads from `relay-v*` tags.

## Signing in

Settings keeps OAuth tokens in this browser's IndexedDB.

- **ChatGPT** uses OpenAI's dynamic public client with PKCE. Its token calls the OpenAI Responses API through the Noveo Network extension or paired Noveo Relay app, and is refreshed before it expires.
- **ChatGPT plan (Codex)** signs in the way Codex does. OpenAI's sign-in and Codex refuse requests from a web page, so they go through the paired Noveo Relay. With the Relay running, OpenAI's page comes back to it on `localhost:1455` and the sign-in finishes by itself; without it, you enter a short code at OpenAI or paste the address it opened.
- **Anthropic** is experimental and follows Pi's `custom-provider-anthropic` example: Claude Code's OAuth client, PKCE and a pasted authorization code. Model calls adapt [`pi-sub-anthropic`](https://github.com/spksoft/pi-sub-anthropic) 0.1.13's native Messages method, including its subscription request layout, tool streaming and billing attestation. It is not an Anthropic-issued Noveo integration. Before every sign-in, Settings warns that Anthropic may revoke the token, throttle the account or suspend Claude access. The visitor must explicitly accept responsibility and liability, including possible loss of access. The Noveo Network extension or paired Noveo Relay app exchanges and refreshes tokens and makes model calls on the user's own machine. Tokens then stay in the browser's IndexedDB. API keys remain available.
- **OpenRouter, Hugging Face, Pollinations and EUrouter** use their own public app flows.
- **Kimi** takes an API key. Its account sign-in is for Kimi's own apps, not third-party OAuth clients.

Every model source has a **Connection** setting. **Automatic** tries the browser first and uses the extension or Relay when CORS blocks it. **Extension or Relay** forces every model request through the visitor's own extension or paired app, including for custom OpenAI-compatible servers. OpenAI and Anthropic OAuth require this mode.

`node scripts/oauth-check.mjs` checks these in Chrome: the authorize addresses, popup callbacks, handling of a bad code, and the public model endpoints. A full sign-in and model turn needs an account.

## Hosting

`pnpm deploy` (`scripts/deploy.mjs`) publishes to Cloudflare Workers Static Assets. The disk image ships as static files that the page's Service Worker puts back together. [noveo.dev](https://noveo.dev) serves the landing page and the app (at /app). [vøid.dev](https://vøid.dev) and [v0id.build](https://v0id.build), its old names, redirect to it. `infra/` holds the Terraform for the zones, domains and redirects.

Contributors and coding agents: read [`AGENTS.md`](AGENTS.md) first.

## Limits

- It needs Chrome or another browser with WebAssembly JSPI.
- Without the extension or the Relay, the tab can only reach sites that allow browser requests (CORS).
- Linux in the tab uses the network as usual: `bun add`, `curl`, `git` and Node's `fetch()` take ordinary `https://` addresses. Without the Relay it reaches only sites that allow browser requests, over HTTP. A blocked site says so in one line. With the Relay paired it reaches the rest, including your local network.

## Licence

[Apache-2.0](LICENSE). If you redistribute Noveo or build on it, keep the licence and the [NOTICE](NOTICE) file, and mark the files you changed. The bundled docs keep their own licences, and each search result names its source:

- Next.js (vercel/next.js) and shadcn/ui (shadcn-ui/ui): MIT.
- Radix Primitives (radix-ui/website): MIT, © 2024 WorkOS.
- React (reactjs/react.dev) and Drizzle ORM (drizzle-team/drizzle-orm-docs): CC BY 4.0.
- Supabase (supabase/supabase, the database and auth guides): Apache-2.0, © Supabase, Inc.
- Tailwind CSS (tailwindlabs/tailwindcss.com) is not openly licensed, so only its titles, headings and class names are indexed, with links.

The agent's tools use bippy (MIT) to locate picked elements and axe-core (MPL-2.0) for accessibility checks, both unmodified npm packages.
