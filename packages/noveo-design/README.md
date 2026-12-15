# noveo-design

Design systems for [Noveo](https://noveo.dev): bring any design system into a project, try it on
in the preview, apply it, and keep the agent on it.

| Part | Path | What it does |
|---|---|---|
| Tools | `tools/design.js` | `design_import`, `design_try_on`, `design_apply`, `design_audit`, `design_systems`, and a check on the agent's file writes |
| Skill | `skills/design-system/` | How the agent brings a system in and stays on it |
| Command | `commands/design-system.md` | `/design-system <url, theme or tokens>` |

- **Import** a shadcn or tweakcn theme, a Tailwind 4 `@theme` block, any stylesheet's custom
  properties, or design tokens JSON (W3C or Tokens Studio). For a website, the agent fetches its
  stylesheet.
- **Try it on**: the preview shows the system on your app, its colours mapped onto the project's
  own token names. Nothing in the project changes.
- **Apply** writes the tokens into `app/globals.css`, the font imports into the layout and a
  Theme section into `DESIGN.md`.
- **Stay on it**: after each file the agent writes, it hears about hard-coded colours, Tailwind
  palette classes, arbitrary sizes and inline fonts, with the nearest token for each. Turn on
  Strict in its settings to refuse those writes instead. `/design-audit` checks the whole project.

It asks to read and change the project's files, keep its imported systems per project, follow
the agent's file writes, and restyle the preview.

## Install

`https://noveo.dev/app?install=npm:noveo-design`

## Build and test

```sh
npm install
npm test
```

`tools/` is build output: `npm pack` and `npm publish` build it first (`prepack`). Bump `version`
and push to main to publish.
