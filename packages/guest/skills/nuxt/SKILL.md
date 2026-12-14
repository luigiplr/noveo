---
name: nuxt
description: Nuxt 4 with Vue 3 here. The app/ folder, file routes, auto-imports, data fetching with useFetch, server routes under server/, links that keep the /preview base path, and where to check Nuxt's API. Read before adding pages, composables or server routes.
---

# Nuxt here

The preview reaches the dev server at `/preview` on port 3000. `nuxt.config.ts` sets `app.baseURL: "/preview/"` and `devServer`; keep both, and keep devtools and telemetry off.

## Layout (Nuxt 4)

- App code is under `app/`: `app/app.vue` (root), `app/pages/` (file routes; add the folder, then render `<NuxtPage />` in `app.vue`), `app/layouts/`, `app/components/`, `app/composables/`.
- Components, composables and Vue APIs (`ref`, `computed`) are auto-imported. Don't import them by hand.
- Write components with `<script setup>`.
- Server code is under `server/` at the root: `server/api/hello.get.ts` answers `/api/hello`. Use `defineEventHandler`, `readBody`, `getQuery`.

## Links and data

- Links: `<NuxtLink to="/about">`. It adds the base path; a plain `<a href="/about">` doesn't.
- Fetch data with `useFetch("/api/items")` or `useAsyncData`, which run once on the server and hydrate. `$fetch` is for event handlers.
- Secrets go in `runtimeConfig` (server-only keys) in `nuxt.config.ts`, read with `useRuntimeConfig()`. Keys under `runtimeConfig.public` reach the browser.
- A real database: see the `database` guide. Query it only in `server/`.

## Images

Import from `app/assets/images/` in `<script setup>` (`import hero from "~/assets/images/hero.jpg"`). Files in `public/` are served as they are, under the base path.

## Checking an API

`search_docs` searches this framework's docs, indexed in the tab: start there. Then:

1. The types that ship with this version: `node_modules/@nuxt/schema/dist/index.d.mts` documents every config key; grep `node_modules/nuxt/dist` for a composable.
2. Online: `https://nuxt.com/llms.txt` lists the docs; pages like `https://nuxt.com/docs/4.x/getting-started/data-fetching` (these may need the visitor's extension or Relay).

## Styling

Tailwind CSS v4 through `@tailwindcss/vite`, loaded from `app/assets/css/main.css` by `css` in `nuxt.config.ts`. `<style scoped>` keeps a component's CSS to itself.

## Build

`bun run build` writes `.output/`.
