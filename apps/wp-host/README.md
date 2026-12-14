# Noveo's WordPress host

The page Noveo embeds for WordPress projects, served from **wp.noveo.dev**. It runs PHP and
WordPress in the visitor's browser with [WordPress Playground](https://github.com/WordPress/wordpress-playground)'s
packages, keeps each project's site in this origin's OPFS, and talks to Noveo only by
`postMessage` (the contract is `src/wp/protocol.ts` in the repo root).

This folder is licensed **GPL-2.0-or-later** (see `LICENSE`), because it bundles Playground's
GPL packages. The rest of Noveo is Apache-2.0 and talks to it as a separate program.

```sh
pnpm --filter @noveo/wp-host dev      # http://localhost:5280 (Noveo's dev server embeds it)
pnpm --filter @noveo/wp-host build    # fetches the pinned WordPress into public/wp/, then builds dist/
```

- `src/host.ts`: the page. Answers only a parent on Noveo's origins.
- `src/php-worker.ts`: PHP and WordPress, one project per worker.
- `public/sw.js`: sends `/site/<project>/…` requests to the page that runs that project.
- `src/backup/`: reads site backups (.zip, .wpress, .sql, .tar.gz) and imports their database.
- `scripts/fetch-assets.mjs`: the pinned WordPress release and SQLite driver.
