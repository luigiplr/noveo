# v0id

Describe an app and watch it run. An AI agent builds a real Next.js app (Turbopack, Tailwind, pnpm) on Linux running inside your browser tab, with a live preview beside the chat.

**Live:** https://v0id.build

- **All in the tab.** A Linux kernel compiled to WebAssembly ([unkernel](https://github.com/pithings/unkernel)) runs Node and `next dev --turbopack`. The agent is [fx](https://fx.sh) (Vercel Labs), running as WebAssembly through `libfx/browser`.
- **No sign-up, no servers.** Code, chats and keys stay in your browser. Model calls go straight from your tab to the provider you pick. The site is static files on Cloudflare.
- **Bring your own model.** v0id sells no AI credits. Paste a key (OpenAI, Anthropic, Gemini, Kimi, xAI, Groq, Mistral, DeepSeek, OpenRouter, AI Gateway, or any OpenAI-compatible server), or sign in with OpenRouter, Hugging Face or Pollinations.

## What's in it

- **Chat** (assistant-ui) and the real **fx terminal**, sharing one conversation, synced at the end of each turn.
- **Preview**, a **Linux** shell and **Files** (Monaco). The right-hand panes can pop out into their own windows, and the preview has DevTools.
- **Agent tools:** files, a shell in the guest, a browser driver with a visible cursor (screenshots, clicks, typing), `check_preview`, `web_fetch`, `web_search` and `search_docs` (bundled Next.js, React, shadcn and Tailwind docs).
- **Projects** that persist across reloads. Import from a folder or a GitHub repo, push to GitHub, download as .zip, deploy to Vercel.
- **Fast starts:** a warmed memory snapshot brings Next.js up in seconds.

## Run it locally

```sh
pnpm install
pnpm disk:bake    # builds the Linux image into public/unk/ (takes a while)
pnpm dev          # http://localhost:5173
```

Open it in Chrome (WebAssembly JSPI is required) and add a model in Settings. With Tailscale [Aperture](https://tailscale.com/kb/aperture), `APERTURE_URL=https://aperture.<your-tailnet>.ts.net pnpm dev` routes model calls through your tailnet with no key in the page. `?intro=1` replays the welcome, `?intro=0` skips it, and ⌘⇧U replays it in dev.

## Hosting

`pnpm build && pnpm exec wrangler deploy` publishes to Cloudflare Workers Static Assets. The disk image ships as static files that the page's Service Worker stitches back together. `infra/` holds the Terraform for the zones, domains and redirects. `AGENTS.md` has the project's rules for contributors and coding agents.

## Limits

- Chrome, or another browser with WebAssembly JSPI.
- The tab can only reach sites that allow browser requests (CORS); features that need others are hidden.
- Linux in the tab has no general network access, so it installs only what's in the image.

## Licence

MIT. The bundled docs keep their own licences: Next.js and shadcn/ui are MIT, the React docs CC BY 4.0. Tailwind's docs are indexed by title and link only.
