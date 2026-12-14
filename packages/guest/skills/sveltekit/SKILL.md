---
name: sveltekit
description: SvelteKit 3 with Svelte 5 runes here. Routes, load functions, form actions, server-only code, links that keep the /preview base path, and where to check the docs (an llms.txt per topic, and a Svelte docs connection). Read before writing routes or Svelte components.
---

# SvelteKit here

The preview reaches the dev server at `/preview` on port 3000. `vite.config.js` passes `paths: { base: "/preview" }` to SvelteKit and sets `server`; keep both. The starter uses the static adapter, which builds a single-page fallback. Server code (`+page.server.js`, `+server.js`, form actions) works in the preview but not in a static build: once the app has any, switch to the adapter for where it will be deployed (`@sveltejs/adapter-node`, `-cloudflare`, `-vercel`) and say so.

## Svelte 5, not Svelte 4

Your training may predate runes. In this project:

- State: `let count = $state(0);` Derived values: `let double = $derived(count * 2);` Side effects: `$effect(() => { … })`, rarely.
- Props: `let { title, children } = $props();` Render children with `{@render children()}`, not `<slot />`.
- Events are attributes: `onclick={…}`, not `on:click`. Component events are callback props.
- Shared state lives in a `.svelte.js` module exporting `$state` objects.

## Routes and data

- Pages: `src/routes/**/+page.svelte`; layouts `+layout.svelte`; params `[slug]`.
- Load data in `+page.js` (runs on both sides) or `+page.server.js` (server only: secrets, a database). The page reads it with `let { data } = $props();`.
- Forms: `actions` in `+page.server.js`, a plain `<form method="POST">` and `use:enhance` from `$app/forms`.
- APIs: `+server.js` exporting `GET`/`POST`.
- Code under `src/lib/server/` can only be imported on the server; put database access there (see the `database` guide).
- Links and redirects keep the base path: `import { base } from "$app/paths";` then `href="{base}/about"`. `goto` and `redirect` take the full path too.

## Images

Import from `src/lib/images/` (`import hero from "$lib/images/hero.jpg"`). Files in `static/` are served as they are, under the base path.

## Checking an API

`search_docs` searches this framework's docs, indexed in the tab: start there. Then:

1. The "Svelte docs" connection (Settings → Connections) searches the docs and checks a component for mistakes; use it when it's there.
2. Each docs topic has an llms.txt: `https://svelte.dev/docs/kit/llms.txt`, `https://svelte.dev/docs/svelte/llms.txt`, or one page's, e.g. `https://svelte.dev/docs/kit/routing/llms.txt`. A smaller digest of everything: `https://svelte.dev/llms-small.txt`.
3. The types that ship with this version: `node_modules/@sveltejs/kit/types/index.d.ts` and `node_modules/svelte/types/index.d.ts`.

## Styling

Tailwind CSS v4 (`src/app.css`, imported in the root `+layout.svelte`). A component's `<style>` is scoped to it.

## Build

`bun run build`.
