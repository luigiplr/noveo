# noveo-saas-starter

A [Noveo](https://noveo.dev) package with everything a small SaaS app starts from:

| Part | Path | What it does |
|---|---|---|
| Template | `templates/saas-starter/` | A Next.js app with a landing page, a pricing page and a dashboard shell. It uses only packages the Noveo starter already has, so it opens at once. |
| Skill | `skills/saas-pages/` | How to write landing, pricing and sign-up pages with plain, specific copy. |
| Prompt | `prompts/pricing-page.md` | `/pricing-page` in the chat adds or redoes the pricing page. |
| Theme | `themes/ember.json` | Warm paper, dark ink and a burnt orange brand, with Fraunces and Instrument Sans. |

It runs no code: there's no extension in it, so it asks for no permissions.

## Install

Open `https://noveo.dev/app?install=npm:noveo-saas-starter`. Noveo shows what the package
holds before anything is installed.

## Try it before publishing

From the repository root, `pnpm test` checks this package with Noveo's own manifest parser
(`scripts/noveo-saas-starter.test.mjs`). `npm pack --dry-run` in this folder lists exactly what
would be published.

## Publish

For the maintainer, from this folder, with a version that isn't on npm yet:

```sh
npm publish --access public
```

`--access public` is only required for a scoped name, but it's harmless here and keeps the
command the same if the package is ever renamed to `@noveo/saas-starter`.

## License

MIT
