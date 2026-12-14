---
name: vite
description: Vite 8 projects here, React or plain HTML. The /preview base path, where files and images go, client-only limits, and where to check Vite's API before guessing. Read before changing vite.config.js or adding pages.
---

# Vite here

The preview reaches the dev server at `/preview` on port 3000. `vite.config.js` sets `base: "/preview/"` and `server`; keep both as they are or the panel goes blank.

## The base path

- In code, build URLs from `import.meta.env.BASE_URL` (it is `/preview/` here and `/` after a deploy at the root). Never write a bare `/about` or `/logo.svg`.
- Import images and other assets from `src/` (`import hero from "./assets/images/hero.jpg"`); Vite adds the base path and fingerprints the file.
- Files in `public/` are served as they are, under the base path. In an `.html` page refer to them relatively (`images/hero.jpg`), not from `/`.

## React (Vite + React)

- `src/main.jsx` mounts `src/App.jsx`. There is no router: add `react-router` (`bun add react-router`) for more than one screen, with `<BrowserRouter basename={import.meta.env.BASE_URL}>`.
- Everything runs in the browser. Keep data in React state or `localStorage`, and call outside APIs with `fetch`. An API that refuses browser requests (CORS) needs a server, which this kind of project doesn't have: say so and suggest a framework that has one (Next.js, SvelteKit, Nuxt, React Router).
- Secrets can't be kept in a client-only app. `import.meta.env.VITE_*` values are public: never put a secret key there.

## Plain HTML

- Each page is an `.html` file at the root, sharing `style.css` and `main.js`. Link pages relatively (`about.html`).
- For a production build, list every page in `vite.config.js` under `build.rollupOptions.input`.
- Keep it framework-free unless the person asks. Small interactivity is plain DOM code in `main.js`.

## Checking an API

`search_docs` searches this framework's docs, indexed in the tab: start there. Then:

1. The types that ship with this exact version: `node_modules/vite/dist/node/index.d.ts` (grep for the option, then read its comment).
2. Online: `https://vite.dev/llms.txt` lists the docs; `https://vite.dev/config/` has every option. These may need the visitor's extension or Relay.

## Styling

Tailwind CSS v4 through `@tailwindcss/vite`. The stylesheet starts with `@import "tailwindcss";`; put theme tokens there with `@theme`.

## Build

`bun run build` writes `dist/`. Publishing from Noveo builds it for you.
