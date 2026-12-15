# Noveo plugins

A Noveo plugin is an npm package (or a folder in a GitHub repo) that adds things to Noveo:
tools the agent can call, skills it reads, slash commands, templates to start projects from,
and design systems for the apps people build. A plugin can hold any mix of these.
`packages/noveo-saas-starter` (templates, a skill, a command, a design system) and
`packages/noveo-sculta` (tools in WebAssembly, and a skill) in this repo are complete examples.

## The manifest

Your `package.json` is the manifest. Three things make it a Noveo plugin:

```json
{
  "name": "noveo-saas-starter",
  "version": "0.1.0",
  "license": "MIT",
  "keywords": ["noveo-plugin"],
  "engines": { "noveo": "^1.1.0" },
  "noveo": { "displayName": "SaaS starter", "categories": ["templates"] }
}
```

- The `noveo-plugin` keyword (on npm) or topic (on GitHub) gets it listed.
- `engines.noveo` is a semver range. Noveo installs the newest version whose range includes the
  API version it runs (1.1.0 today).
- The `noveo` key is optional. It holds the display name, up to three categories, the
  permissions and hosts your tools need, and where each part lives if you don't use the
  folders below. `apps/web/src/plugins/manifest.ts` has the full schema.

Plugins made before 1.1 keep working: the `noveo-package` keyword still lists them, and the old
part names (`extensions`, `prompts`, `themes`, and their folders) read as tools, commands and
design systems.

## Parts

Put each part in its folder and Noveo finds it. To use other paths, list globs under the same
name in the `noveo` key (`"commands": ["slash/*.md"]`); `!` leaves files out, and `[]` turns
a kind off.

| Part | Default place | What it is |
|---|---|---|
| Tools | `tools/*.js` | An MCP server bundle, run in a sandbox |
| Skills | `skills/<name>/SKILL.md` | An Agent Skills folder |
| Commands | `commands/*.md` | A slash command |
| Templates | `templates/<slug>/` | A project's files, plus a `template.json` |
| Design systems | `design/*.json` | Tokens and fonts for an app |

People can turn single parts off after installing. Only the parts that are on do anything.

### Templates

A folder with the project's files and a `template.json`:

```json
{ "name": "SaaS starter", "description": "Landing page, pricing and a dashboard shell", "kind": "next" }
```

`kind` is `next` (the default) or another Node framework Noveo runs (`vite`, `astro`,
`sveltekit`, `nuxt`, `react-router`, `static`). Without a `template.json`, Noveo uses the
folder's name and its `package.json` description. `template.json` isn't copied into the project.

Leave out `node_modules`, `.next` and `next.config.*`: Noveo skips the first two and supplies its
own config for the preview. A Next.js template whose dependencies are all ones the Noveo starter
already has, at the same versions, opens at once with no install. The list is in
`apps/web/src/plugins/warmStarter.ts`. Anything more works too, it just installs first.

### Skills

A folder with a `SKILL.md` whose frontmatter has a `name` and a `description`. The name must
be the folder's name (lowercase, digits and hyphens). Other files in the folder can be read too.
Skills show up in Settings → Skills under your plugin, where people turn them on and off,
and the agent reads them when a task fits.

### Commands

A Markdown file. The frontmatter is optional:

```markdown
---
name: pricing-page
description: Add or redo the pricing page
argument-hint: plans and prices
---

Add a pricing page. What the person said: $ARGUMENTS
```

`/pricing-page two plans, $9 and $29` sends the body with `$ARGUMENTS` replaced. Without
`$ARGUMENTS`, whatever follows the command goes after the body. The name defaults to the file's
name. If it's taken by a built-in command or another plugin, your plugin's name goes in front.

### Design systems

A design system styles the apps people build in Noveo. It doesn't change how Noveo looks.

```json
{
  "name": "Ember",
  "description": "Warm paper and a burnt orange brand",
  "colors": { "brand": "oklch(0.58 0.16 42)", "ink": "oklch(0.24 0.02 45)", "paper": "oklch(0.98 0.01 80)" },
  "dark": { "brand": "oklch(0.7 0.15 45)", "ink": "oklch(0.95 0.01 80)", "paper": "oklch(0.2 0.015 45)" },
  "fonts": { "sans": "@fontsource-variable/instrument-sans", "display": "@fontsource-variable/fraunces" },
  "radius": { "lg": "0.625rem" }
}
```

Applying one writes Tailwind tokens (`--color-brand`, `--font-display`, `--radius-lg`) into the
project's `app/globals.css`, imports the fonts in its layout, adds them to its `package.json`,
and adds a Theme section to its `DESIGN.md`, which the agent follows. Applying another replaces
it. Fonts must be ones the starter has installed (the list is in `apps/web/src/plugins/themes.ts`), so they
work offline. Design systems are for Next.js projects for now.

### Tools

An ES module that runs an MCP server, in a sandboxed frame on another origin. It can reach only
the hosts it names and do only what it was granted. Ask for what you need in the `noveo` key:

| Permission | What it allows |
|---|---|
| `files:read` / `files:write` | Read or change the open project's files |
| `guest:exec` | Run commands in the tab's Linux |
| `net` | Reach the hosts listed in `noveo.net` |
| `storage` | Keep a little data of its own |
| `secrets:request` | Ask the person to type a key |

People see these before installing and can grant less. An update that asks for more waits until
they agree. Skills, commands, templates and design systems run no code and need no permissions.

The bundle talks to Noveo through `globalThis.noveoHost`:

- `noveoHost.transport()` is an MCP transport to Noveo's own server (`noveo-host`), which has the
  tools your grant allows: `read_file`, `write_file`, `exec`, `fetch`, `storage_get`… `write_file`
  takes `encoding: "base64"` for binary files.
- `noveoHost.wasm("engine.wasm")` compiles a WebAssembly module your plugin ships, and
  `noveoHost.file(path)` returns its bytes. Put `.wasm` files in the bundle's folder or below it:
  install keeps them with the bundle, checked like every other file, and paths are relative to
  the bundle's folder. Compile from these bytes; the sandbox can't fetch your plugin's files.

`packages/noveo-sculta` is a complete example: a 3D modeling engine in WebAssembly behind an
MCP server, with a test that runs the built bundle against a stub sandbox.

### Every harness gets your tools

Noveo's own agent calls a plugin's tools directly. The coding CLIs in the tab's Linux get
them too, through the `noveo-mcp` command, which connects a program in Linux to your server in
its sandbox. Your code still runs in the browser:

- Claude Code, Codex and OpenCode start with each plugin's tools in their MCP config.
- Anything with a shell runs `noveo-mcp list`, `noveo-mcp tools <server>` or
  `noveo-mcp call <server> <tool> '<json>'`. Each call starts a fresh server.

The server's name is your plugin's name without a scope or a `noveo-` prefix. Write tools that
make sense to any agent, and mention `noveo-mcp call` in a skill if shell agents should use them.

## Listing

Publish to npm with the `noveo-plugin` keyword, or add the `noveo-plugin` topic to a public
GitHub repo. The hub picks up new plugins and versions about every 30 minutes. Listings are
made by their authors and aren't reviewed, except the few in `apps/web/src/plugins/featured.json`.

Installs are pinned: an exact npm version, checked against npm's published integrity hash, or
a git commit, with each file checked against that commit. The files are kept in the browser,
so nothing is fetched again until the person updates.

## Trying it locally

1. Validate the manifest the way Noveo does. The example's check is a short script to copy:
   `apps/web/scripts/noveo-saas-starter.test.mjs`.
2. Run `npm pack --dry-run` and make sure every part is in the list. Use `files` in
   `package.json` to publish only what you mean to.
3. Push to a GitHub repo and install it by commit:
   `https://noveo.dev/app?install=git:github.com/<you>/<repo>`. Add `/<subdir>` for a plugin in
   a subfolder. Nothing installs until you confirm.
