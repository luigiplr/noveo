<p align="center">
  <a href="https://noveo.dev"><img src="apps/web/public/noveo-mark.png" width="80" height="80" alt="Noveo"></a>
</p>

<h1 align="center">Noveo</h1>

<p align="center">
  <strong>A private AI app builder that runs in your browser.</strong><br>
  Describe an app and an agent builds it, running live in the tab.
</p>

<p align="center">
  <a href="https://noveo.dev"><img alt="Try it at noveo.dev" src="https://img.shields.io/badge/try_it-noveo.dev-8fb0ff?style=flat-square"></a>
  <a href="LICENSE"><img alt="Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-444?style=flat-square"></a>
  <img alt="No account needed" src="https://img.shields.io/badge/account-not_needed-444?style=flat-square">
</p>

<p align="center">
  <a href="https://noveo.dev"><img src="docs/readme/home.jpg" alt="The noveo.dev homepage: the hero inside a browser window, over a dusk sky" width="900"></a>
</p>

## Why Noveo

- **It all runs in the tab.** Linux, Node, PHP, the agent and your app, compiled to WebAssembly and running in the page you have open.
- **Private by design.** No server of ours sees your code, chats or keys. Model calls go straight from your browser to the provider you pick.
- **Bring your own model.** Sign in with ChatGPT, OpenRouter, Hugging Face and more, or paste a key for any major provider.
- **Many stacks.** Next.js, WordPress, Expo, Vite + React, Astro, SvelteKit, Nuxt, React Router or plain HTML.
- **Free, with no sign-up.** Open source under Apache-2.0.

<p align="center">
  <img src="docs/readme/app.jpg" alt="The Noveo app: chat on the left, the live preview on the right" width="900">
</p>

## What you get

| | |
|---|---|
| **Chat and terminal** | Talk to the agent, or use the fx terminal it runs in |
| **Live preview** | Point at part of the page and say what to change |
| **Undo anything** | Every turn is a commit you can go back to |
| **Packages** | Templates, extensions, skills and themes from npm and GitHub, each sandboxed |
| **Publish** | To Vercel, Cloudflare, Railway or GitHub, or download a .zip |
| **Build together** | Share a session, end-to-end encrypted |

## Run it locally

```sh
git clone https://github.com/luigiplr/noveo && cd noveo
mise install && pnpm install
pnpm disk:bake    # builds the Linux image (takes a while)
pnpm dev          # https://noveo.localhost
```

Use Chrome (Noveo needs WebAssembly JSPI) and add a model in Settings.

## The repository

A pnpm workspace, with [Turborepo](https://turborepo.com) running each package's tasks
(`pnpm typecheck`, `pnpm test`, cached) and oxlint over the whole tree (`pnpm lint`).

| | |
|---|---|
| `apps/web` | Noveo itself: the app (`src`, `app`), its Cloudflare Worker (`worker`), the disk bake and deploy (`scripts`), the e2e suite (`e2e`) and the unkernel lab (`lab`) |
| `apps/wp-host` | The WordPress host on wp.noveo.dev (GPL, kept out of the app's bundle) |
| `apps/wp-plugin` | The Noveo Connect WordPress plugin |
| `apps/sites` | The Worker that serves published sites on *.noveo.site |
| `apps/relay` | Noveo Relay, the optional desktop companion (Tauri) |
| `apps/extension` | The CORS extension |
| `packages/guest` | What goes onto the Linux disk: the starter, the guides, the guest's network proxy |
| `packages/wp-protocol`, `packages/page-snapshot`, `packages/sites-registry`, `packages/protocol` | Code two apps share |
| `packages/config` | The shared tsconfig |
| `packages/noveo-saas-starter` | Published to npm on its own |
| `infra` | Cloudflare, in Terraform |

## Learn more

- **[The guide](docs/guide.md):** everything in the app, the CORS extension and Relay, signing in, hosting and limits
- **[Packages](docs/packages.md):** make and publish your own
- **[AGENTS.md](AGENTS.md):** for contributors and coding agents
- **[Privacy](https://noveo.dev/privacy)** and **[Terms](https://noveo.dev/terms)**

## Licence

[Apache-2.0](LICENSE). Keep the licence and the [NOTICE](NOTICE) file if you redistribute it. Third-party licences are listed in [the guide](docs/guide.md#third-party-licences).

<p align="center"><sub>Proudly built in Canada.</sub></p>
