# Guides for the agent

Noveo bakes these into the guest at `~/.factory/skills` (scripts/bake-disk.mjs). They are plain files the agent reads when it needs them. They are not pasted into the system prompt: libfx's `createSkillsAdapter` (0.0.20) puts every skill's whole body in the prompt and has no on-demand loading.

| Folder | What it is | Source | Licence |
|---|---|---|---|
| `design/` | Noveo's own entry point: brief, tokens first, the rules in the app's DESIGN.md, a look at 390 px | this repo | Apache-2.0 (this repo) |
| `nextjs/` | Noveo's own: where to check Next.js 16 before using an API | this repo | Apache-2.0 (this repo) |
| `database/` | Noveo's own: the local Postgres (PGlite) and Drizzle, the database tools, and deploying with Supabase or Neon | this repo | Apache-2.0 (this repo) |
| `vite/`, `astro/`, `sveltekit/`, `nuxt/`, `react-router/`, `expo/`, `wordpress/` | Noveo's own, one per kind of project (`src/targets.ts`): its base path, conventions, traps here, and where its docs are | this repo | Apache-2.0 (this repo) |
| `design-taste/` | The rules of tasteskill 2.5.1 that hold without its kit and scripts, rewritten for this environment; `references/copy-tells.md` unchanged | `design-taste-frontend` 2.5.1 by Leonxlnx | MIT, `design-taste/LICENSE` (© 2026 Leonxlnx) |

## Published skills, pinned

The rest come from their publishers, pinned by commit and content hash in `packages/guest/skills-lock.json` and pulled down with the `skills` CLI (vercel-labs/skills, exact version in package.json): `pnpm skills:install` restores them into `packages/guest/.agents/skills/` (gitignored). `pnpm build`, `pnpm deploy` and `pnpm disk:bake` run it first, and the bake puts them next to the guides above in `~/.factory/skills`.

| Skill | Publisher | Licence |
|---|---|---|
| `frontend-design` | [anthropics/skills](https://github.com/anthropics/skills) | Apache-2.0, its `LICENSE.txt` |
| `vercel-react-best-practices`, `web-design-guidelines`, `vercel-react-native-skills` | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) | MIT |
| `expo-overview`, `expo-router`, `expo-native-ui`, `expo-ui`, `expo-animation` | [expo/skills](https://github.com/expo/skills) | MIT |
| `svelte-core-bestpractices` | [sveltejs/ai-tools](https://github.com/sveltejs/ai-tools) | MIT |
| `antfu-vite`, `antfu-nuxt` (renamed from `vite`, `nuxt`, so they sit beside ours), `vue` | [antfu/skills](https://github.com/antfu/skills) | MIT |
| `wordpress-router`, `wp-plugin-development`, `wp-block-development`, `wp-block-themes`, `wp-rest-api` | [WordPress/agent-skills](https://github.com/WordPress/agent-skills) | GPL-2.0-or-later. On the disk only: Settings bundles the others' SKILL.md into the app, and GPL code stays out of Noveo's bundle |

To add or update one, run the `skills` CLI in `guest/` (`DO_NOT_TRACK=1 pnpm exec skills add <owner/repo> -s <skill> -a codex --copy -y`, or `skills update`), add it to `src/targets.ts` and `BUILTIN_META` in `src/skillsCatalog.ts`, commit the lock and rebake.

Left out on purpose:

- **shadcn's skill** (shadcn-ui/ui `skills/shadcn`, MIT). It drives the `shadcn` CLI against ui.shadcn.com, which the guest can't reach, and the starter has no components.json yet. Add it when the starter ships shadcn components.
- **Next.js's own docs** are not copied here. They already ship with Next.js at `node_modules/next/dist/docs/` (MIT), and the bake keeps them.
- **tasteskill's scripts, assets and browser gate.** They need Chrome, ffmpeg and Claude Code hooks.

The chat agent's index lists only the built-in guides that fit the open project's kind (`guides` in `src/targets.ts`); every guide stays readable. Visitors turn guides off and add their own in Settings → Skills (`src/skillsCatalog.ts`). Added ones go to `~/.factory/skills/user/<name>/` and stay in the browser's IndexedDB too, so a fresh disk gets them back on boot. The agent's prompt lists only the guides that are on, one line each, and `read_file` refuses the rest.

Noveo's own guides are edited here and baked as they are.
