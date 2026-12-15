# The Noveo guide

The details behind the [README](../README.md): what's in the app, running it locally, getting past CORS, signing in, hosting and the limits.

## What's in it

| | |
|---|---|
| **Chat** | assistant-ui, sharing one conversation with the real **fx terminal**, synced at the end of each turn |
| **Preview** | The running app, with DevTools. Select an element and your next message carries its source location and a crop of it. The design panel changes its text, type, colours, spacing, size, border, layout and image straight in the source, with no model call; double-click its text to change it in place. Errors get a Fix it button |
| **Comments** | Press C on the preview and click a spot to pin a note there, like Figma's comments. Reply, resolve, or hand one (or every open one on the page) to the agent. Kept per project in this browser; in a shared session everyone sees them live |
| **Linux** | A shell in the guest |
| **Files** | A Monaco editor over the project |
| **Agent tools** | Files, a guest shell, a browser driver with a visible cursor (screenshots, clicks, typing), `check_preview`, `diagnostics` (tsc, ESLint, next dev and console errors, with a bounded fix-it pass after each turn), `diff_since`, `restore`, `get_selection`, `db_schema`, `db_query` and `migrate` (a local Postgres, PGlite with Drizzle, installed on first use), `generate_image` (with your own OpenAI or xAI key), `download_image` (saves an image up to 20 MiB into the project, with extension/Relay fallback for hotlink blocks), `design_review` (a reviewer with vision looks at the page at 400 and 1440 px, light and dark), `audit_page` (axe-core accessibility checks and timing numbers), `web_fetch`, `web_search`, and `search_docs` (the docs for the project's framework and libraries, from Next.js and React to Astro, SvelteKit, Nuxt, React Router, Vite and Expo, searched in the tab) |
| **Memory** | Durable facts and preferences, scoped to one project or all projects. Relevant entries join a turn through Orama search in the tab; `save_memory`, `search_memory` and `forget_memory` let the agent manage them explicitly. Records live in IndexedDB and update live across tabs through BroadcastChannel, with Web Locks serializing writes and cleanup. Settings → Memory manages global entries; All projects → Project settings manages one project's entries. Optional dreaming uses the selected model after a turn to merge overlapping entries, never to silently delete unique ones |
| **History** | Each project is a git repository: every agent turn is a commit, and the agent can diff and restore |
| **Secrets** | When the app needs an API key, the agent asks for it in a masked field. It's kept per project in this browser and given to the app as `.env.local` only while it runs: never in the project's files, commits or downloads, and never shown to the model |
| **Connections** | Add your own MCP servers in Settings (an address, plus a token or a sign-in) and the agent can use their tools. The tab calls them directly; the list and tokens stay in this browser |
| **Packages** | Extensions, skills, templates, prompts and themes from npm and GitHub, browsed from the top bar. Each install shows what it may do and asks first; an update that asks for more waits for a yes. Extensions run in their own sandbox, can add a pane beside the preview, a host to Publish or a project type, and ask for a key in the chat. Settings › Packages turns each package and each of its parts on or off |
| **Projects** | Saved across reloads. Open any repository as `gh.noveo.dev/owner/repo` (add `/tree/branch` for a branch); public ones need no sign-in, and a private one asks you to connect GitHub. Imports detect the stack and a Turborepo workspace app, then confirm the new project. All projects → Project settings shows its preview, stack, folder, dates, backend and live site, and holds its instructions, memories and Linux memory override. Import from a folder or a GitHub repo, push to GitHub, download as a .zip, host it on noveo.site (free with a Noveo account: 3 sites of up to 100 MB, with a small "Made with Noveo" link and a quick check that you're a person before each new site; a free site that goes six months without a publish comes down, with an email two weeks before; Pro gives 10 sites, no link and no expiry; Roll back reaches a site's last 10 versions), or deploy to Vercel (Cloudflare and Railway through the extension or Noveo Relay). Keep in sync redeploys after each change, and a deploy sends the project's secrets (Supabase's keys, the live site's `DATABASE_URL`) as the host's environment variables, kept in this browser |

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

Some sites block browser requests with CORS. The browser tries direct first. When a site blocks a call, Noveo uses the **Noveo Network** browser extension if it's installed, and otherwise **Noveo Relay**, the desktop app below. Either way, the request goes from your own browser or computer, never through our servers. The same goes for the app you're building: in the preview, a `fetch` to an API that blocks browsers, and an image, font or script from a site that doesn't allow embedding, go the same way. The preview remembers those sites in this browser and sends them that way first next time.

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

### Native workspaces

A paired current Relay can also run the software factory's native tools. In Settings → Network, **Choose workspace** opens Relay's own folder picker and then a native confirmation; pairing alone never grants file or command access. The grant belongs to that browser pairing and lasts until you revoke it, disconnect Relay, stop Relay, or quit Relay. Restarting Relay therefore clears it.

While granted, the agent gets `host_list_files`, `host_read_file`, `host_write_file`, `host_edit_file` and `host_run`, and uses them by default for work in that workspace. The in-tab project and preview stay separate. Native file paths are relative to the chosen folder and cannot follow symlinks outside it; dependency directories, build output and `.env*.local` files are left out of listings, and the agent cannot read or write those secret files. `host_run` starts PowerShell on Windows or `sh` elsewhere in that folder with your normal account permissions: commands are not sandboxed to the folder, which the native confirmation states. Stopping a turn cancels the command's process group; stopping or quitting Relay cancels all of them.

Safari blocks a call from an `https` page to `http://127.0.0.1`, so on a Mac the Relay sets itself up for Safari the first time it starts (and **Set up Safari** in the menu does it again). It makes a certificate for this Mac alone. The root can vouch only for `localhost`, `127.0.0.1` and `::1` (X.509 name constraints), and its private key is thrown away once it has signed the one server certificate, so nothing can sign with it again. macOS asks for your password to trust that root in the login keychain, for SSL only. Turn the prompt down and the Relay won't ask at every launch; the menu item asks again. After that the Relay also answers on `https://127.0.0.1:47834` and `wss://127.0.0.1:47835`. Those ports only decrypt and pass each connection to the plain ones, which make the same checks. Safari uses them; other browsers keep plain loopback.

### Agents on this computer

An agent on your computer, like Claude Code or Cursor, can ask an open Noveo tab to build. The work happens in that tab, as if you'd typed the request: the agent, the files, Linux and the preview stay in your browser. It's off by default. Turn it on in Settings → Computer → Agents, then make a token for each agent. The Relay asks you in its own dialog before it makes one, shows it to the tab once, and keeps only a SHA-256 hash of it. Revoke a token there and that agent is locked out.

While it's on, the Relay serves an MCP endpoint (streamable HTTP, [rmcp](https://github.com/modelcontextprotocol/rust-sdk)) at `http://127.0.0.1:47837/mcp`. It binds loopback only and takes a request only with `Host: 127.0.0.1:47837` or `localhost:47837` and `Authorization: Bearer <token>`. A request from a browser page is refused unless its Origin is Noveo's own, and no CORS headers are sent, so a web page can't drive it. Add it to Claude Code with:

```sh
claude mcp add --transport http noveo http://127.0.0.1:47837/mcp --header "Authorization: Bearer <token>"
```

It has six tools: `list_projects`, `open_project` (by id, or a new one from a starter), `build` (sends the prompt to the project's agent, waits for the turn, streams its progress, and returns the summary, the files changed and the preview URL), `get_preview_url`, `read_file` (never `.env*` files) and `publish` (with your approval on a card in the tab, as when Noveo's own agent publishes). The Relay runs none of them. It hands each call to the paired tab, which long-polls it with signed requests only while the setting is on, runs the call with its own functions and sends the answer back. With no tab open, a call fails with "Open noveo.dev in a browser to build." One tab takes calls at a time. While an agent builds, a bar at the top of the tab names it and offers Stop, and its request shows in the chat under its name. The preview URL opens only in the browser where that tab is open. Turning the setting off, stopping the Relay or quitting it closes the endpoint and fails any call still waiting.

```sh
pnpm desktop        # run the tray app
pnpm desktop:build  # build the Mac app; the GitHub workflow builds Mac, Windows and Linux
```

`.github/workflows/desktop.yml` publishes the downloads from `relay-v*` tags.

## Signing in

Settings keeps OAuth tokens in this browser's IndexedDB.

- **ChatGPT** is experimental and signs in the way Codex does, after Pi's `openai-codex` provider: Codex CLI's OAuth client, PKCE, and a sign-in that ends on `localhost:1455`. A paired Noveo Relay answers there and finishes it; without one you paste that address back. OpenAI's sign-in and Codex refuse requests from a web page, so they go through the extension or the Relay. Settings shows the risk before every sign-in.
- **Anthropic** is experimental and follows Pi's `custom-provider-anthropic` example: Claude Code's OAuth client, PKCE and a pasted authorization code. Model calls adapt [`pi-sub-anthropic`](https://github.com/spksoft/pi-sub-anthropic) 0.1.13's native Messages method, including its subscription request layout, tool streaming and billing attestation. It is not an Anthropic-issued Noveo integration. Before every sign-in, Settings warns that Anthropic may revoke the token, throttle the account or suspend Claude access. The visitor must explicitly accept responsibility and liability, including possible loss of access. The Noveo Network extension or paired Noveo Relay app exchanges and refreshes tokens and makes model calls on the user's own machine. Tokens then stay in the browser's IndexedDB. API keys remain available.
- **Grok** is experimental and uses Grok CLI's OAuth client through `libfx/grok`, with PKCE and the CLI's native model provider. A paired Noveo Relay catches the sign-in at `127.0.0.1:47836/callback`; without one you paste that address back. Token exchange and model calls go through the extension or Relay, and Settings warns about token revocation and account suspension before every sign-in. xAI API keys remain available.
- **Vercel** signs in to AI Gateway; a pasted token works too.
- **OpenRouter, Hugging Face, Pollinations and EUrouter** use their own public app flows.
- **Kimi** takes an API key. Its account sign-in is for Kimi's own apps, not third-party OAuth clients.

Every model source has a **Connection** setting. **Automatic** tries the browser first and uses the extension or Relay when CORS blocks it. **Extension or Relay** forces every model request through the visitor's own extension or paired app, including for custom OpenAI-compatible servers. OpenAI, Anthropic, Kimi and Grok OAuth require this mode.

`node scripts/oauth-check.mjs` checks these in Chrome: the authorize addresses, popup callbacks, handling of a bad code, and the public model endpoints. A full sign-in and model turn needs an account.

## Hosting

`pnpm deploy` (`apps/web/scripts/deploy.mjs`) publishes the app to Cloudflare Workers Static Assets. The large files live on an asset host, assets.noveo.dev: an R2 bucket behind Cloudflare's edge cache, so serving them runs no Worker. That's the Linux disk's pieces (which the page's Service Worker puts back together and keeps), the packed CLI harnesses and the Wasm over Static Assets' 25 MiB limit (DuckDB's, ffmpeg's). Every file there is immutable, named by a version or a content hash, and the deploy uploads what's missing before the Worker goes live. [noveo.dev](https://noveo.dev) serves the landing page and the app (at /app). [vøid.dev](https://vøid.dev) and [v0id.build](https://v0id.build), its old names, redirect to it. `infra/` holds the Terraform for the zones, domains, redirects and the asset host (`infra/assets.tf`). `pnpm dev` serves everything from its own origin.

Contributors and coding agents: read [`AGENTS.md`](../AGENTS.md) first.

## Limits

- It needs Chrome or another browser with WebAssembly JSPI.
- Without the extension or the Relay, the tab can only reach sites that allow browser requests (CORS).
- Linux in the tab uses the network as usual: `bun add`, `curl`, `git` and Node's `fetch()` take ordinary `https://` addresses. Without the Relay it reaches only sites that allow browser requests, over HTTP. A blocked site says so in one line. With the Relay paired it reaches the rest, including your local network.

## Third-party licences

The docs `search_docs` searches are static files on docs.noveo.dev, fetched once per framework and searched in the tab, so a search's words never leave it. They keep their own licences, and each search result names its source:

- Next.js (vercel/next.js) and shadcn/ui (shadcn-ui/ui): MIT.
- Radix Primitives (radix-ui/website): MIT, © 2024 WorkOS.
- React (reactjs/react.dev) and Drizzle ORM (drizzle-team/drizzle-orm-docs): CC BY 4.0.
- Supabase (supabase/supabase, the database and auth guides): Apache-2.0, © Supabase, Inc.
- Astro (withastro/docs), Svelte (sveltejs/svelte), SvelteKit (sveltejs/kit), Nuxt (nuxt/nuxt), Vite (vitejs/vite), React Router (remix-run/react-router) and Expo (expo/expo): MIT.
- Tailwind CSS (tailwindlabs/tailwindcss.com) is not openly licensed, so only its titles, headings and class names are indexed, with links.

Local docs and memory search use Orama (Apache-2.0). The agent's other tools use bippy (MIT) to locate picked elements, axe-core (MPL-2.0) for accessibility checks, and web-tree-sitter (MIT) with the tree-sitter grammars in @vscode/tree-sitter-wasm (MIT) for code outlines, all unmodified npm packages. The data tools run DuckDB-Wasm (`@duckdb/duckdb-wasm`, MIT, with Apache Arrow, Apache-2.0) over the project's CSV, JSON and Parquet files and the official SQLite Wasm build (`@sqlite.org/sqlite-wasm`, public domain) on its SQLite files, both in the tab.

The Service Worker, which keeps the app, the Linux disk and the CLI harnesses for offline use, routes and caches with Workbox (`workbox-routing`, `workbox-strategies`, `workbox-expiration` and `workbox-range-requests`, MIT) and unpacks the disk's pieces with fzstd (MIT).

Some tools run as WebAssembly in the tab, loaded from noveo.dev the first time they're used:

- Formatting (the editor's Format Document and `format_files`): Biome's formatter (MIT OR Apache-2.0) as dprint-plugin-biome (`@dprint/biome`, MIT), run by `@dprint/formatter` (MIT).
- `optimize_images`: jSquash (`@jsquash/webp`, `avif`, `jpeg`, `oxipng` and `resize`, Apache-2.0), Squoosh's builds of libwebp and libavif (BSD), MozJPEG (IJG and BSD), oxipng (MIT) and the resize crate (MIT); minimatch (BlueOak-1.0.0) matches its globs.
- `make_pdf`: Typst (Apache-2.0) through typst.ts (`@myriaddreamin/typst.ts` and its web compiler, Apache-2.0), with Libertinus Serif and Libertinus Mono (OFL-1.1, from `@expo-google-fonts`, MIT). A document with math also downloads New Computer Modern Math (GUST Font License) from jsDelivr, from Typst's own typst-assets release, because no npm package ships a math font Typst can use.
- `convert_media`: ffmpeg.wasm. Its loader, `@ffmpeg/ffmpeg`, is MIT. Its core, `@ffmpeg/core`, is FFmpeg built with libx264, LAME, libvpx, Opus and Vorbis among others, and is GPL-2.0-or-later as a whole. The core loads as its own unmodified files (the Wasm gzipped) and is never part of Noveo's code. Its source and build scripts are at github.com/ffmpegwasm/ffmpeg.wasm (tag v0.12.10), and FFmpeg's own at ffmpeg.org.
- `run_python`: Pyodide (MPL-2.0) and CPython (PSF License), unmodified. Packages the code imports (numpy, pandas and the rest of Pyodide's distribution) download from Pyodide's package index on jsDelivr, and extra pure-Python packages from PyPI through micropip; each keeps its own licence.
