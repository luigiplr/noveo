---
name: react-router
description: React Router 8 in framework mode (formerly Remix) here. The route config, loaders and actions, forms, server-only code, links that keep the /preview basename, and where to check its API. Read before adding routes or data loading.
---

# React Router here

The preview reaches the dev server at `/preview` on port 3000. `react-router.config.js` sets `basename: "/preview/"` and `vite.config.js` sets `base` and `server`; keep them in step and as they are.

## Routes

- Every route is listed in `app/routes.js` (`index("routes/home.jsx")`, `route("about", "routes/about.jsx")`, `layout(…)`, `prefix(…)` from `@react-router/dev/routes`). A file in `app/routes/` that isn't listed there isn't a route.
- `app/root.jsx` is the document (`Layout`) and the top route (`<Outlet />`). Its `ErrorBoundary` catches what a route throws.
- A route module exports: `default` (the component), `loader`, `action`, `meta`, `links`, `ErrorBoundary`, as it needs.

## Data

- `export async function loader({ params, request })` runs on the server before the route renders. The component receives its result as `loaderData` in its props.
- `export async function action({ request })` handles a `<Form method="post">` (from `react-router`) on the same route; then loaders run again, so the page shows fresh data with no client state.
- `clientLoader` and `clientAction` run in the browser instead, when the data lives there.
- Secrets and database access stay in loaders, actions and `*.server.js` modules (see the `database` guide). Never import those from a component.

## Links

`<Link to="/about">`, `<NavLink>`, `<Form>`, `redirect("/login")` and `useNavigate()` all add the basename. A plain `<a href="/about">` doesn't.

## Images

Import from `app/assets/images/` with a relative path (`import hero from "../assets/images/hero.jpg"`). Vite adds the base path.

## Checking an API

`search_docs` searches this framework's docs, indexed in the tab: start there. Then:

1. The types that ship with this version: `grep -rl "<name>" node_modules/react-router/dist --include=*.d.ts | head`.
2. Online, as Markdown: append `.md` to a docs page, e.g. `https://reactrouter.com/start/framework/routing.md`, `https://reactrouter.com/start/framework/data-loading.md` (may need the visitor's extension or Relay).
3. React itself: `search_docs`.

## Styling

Tailwind CSS v4 (`app/app.css`, imported in `app/root.jsx`).

## Build

`bun run build` writes `build/`; `bun run start` serves it.
