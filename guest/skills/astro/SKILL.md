---
name: astro
description: Astro 7 projects here. Pages and layouts, islands only where needed, links that keep the /preview base path, content collections, server endpoints, and where to check Astro's API. Read before adding pages, integrations or server code.
---

# Astro here

The preview reaches the dev server at `/preview` on port 3000. `astro.config.mjs` sets `base: "/preview"` and `server`; keep both, and keep `devToolbar` off.

## Pages and links

- Routes are files in `src/pages/` (`index.astro`, `about.astro`, `blog/[slug].astro`). Shared markup is in `src/layouts/Layout.astro`.
- Build every link from the base: `` href={`${import.meta.env.BASE_URL}/about`} ``. Check how `BASE_URL` ends (`console.log` it once) so you don't double or drop the slash.
- Images: import them from `src/assets/` and render with `<Image src={hero} alt="…" />` from `astro:assets`. Files in `public/` need the base path in their URL.

## JavaScript on the page

- An `.astro` component renders on the server and ships no JavaScript. Most of a content site needs none.
- Small behaviour: a `<script>` tag in the component (bundled, runs once per page).
- A real interactive part: add a UI framework integration (`bun add @astrojs/react react react-dom`, then `react()` in `integrations` in `astro.config.mjs`; Svelte and Vue work the same way), write that part as a component of it, and hydrate it with a `client:` directive (`client:load`, `client:visible`, `client:idle`). Only that island ships JavaScript.

## Content and data

- Collections of posts or entries: content collections in `src/content.config.ts` with a loader (`glob` for Markdown files) and a schema; read them with `getCollection()`.
- Server code: endpoints in `src/pages/**/*.js` exporting `GET`/`POST`. Pages that must render on each request set `export const prerender = false;` and need the adapter for the host when deployed (`@astrojs/node`, `-cloudflare`, `-vercel`); say so when you add one.
- A real database: see the `database` guide. Query it only in frontmatter, endpoints or actions, never in client code.

## Checking an API

1. Search the Astro docs through the "Astro docs" connection, if the person added it (Settings → Connections).
2. The types that ship with this version: `grep -rl "<name>" node_modules/astro/dist --include=*.d.ts | head`.
3. Online: `https://docs.astro.build/en/reference/api-reference/` and the guides beside it (may need the visitor's extension or Relay).

## Styling

Tailwind CSS v4 through `@tailwindcss/vite`, imported once in the layout (`src/styles/global.css`). Component `<style>` blocks are scoped to that component.

## Build

`bun run build` writes `dist/`.
