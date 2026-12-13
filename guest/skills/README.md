# Guides for the agent

Noveo bakes these into the guest at `~/.factory/skills` (scripts/bake-disk.mjs). They are plain files the agent reads when it needs them. They are not pasted into the system prompt: libfx's `createSkillsAdapter` (0.0.20) puts every skill's whole body in the prompt and has no on-demand loading.

| Folder | What it is | Source | Licence |
|---|---|---|---|
| `design/` | Noveo's own entry point: brief, tokens first, the rules in the app's DESIGN.md, a look at 390 px | this repo | Apache-2.0 (this repo) |
| `nextjs/` | Noveo's own: where to check Next.js 16 before using an API | this repo | Apache-2.0 (this repo) |
| `database/` | Noveo's own: the local Postgres (PGlite) and Drizzle, the database tools, and deploying with Supabase or Neon | this repo | Apache-2.0 (this repo) |
| `frontend-design/` | Anthropic's frontend-design skill, unchanged | [anthropics/skills](https://github.com/anthropics/skills/tree/c82f95bc9d46711013adb11f692bcd915f559ce0/skills/frontend-design) at `c82f95b` (2026-12-04) | Apache-2.0, `frontend-design/LICENSE.txt` |
| `web-design-guidelines/` | Vercel's web-design-guidelines skill (1.1.0), unchanged, with the Web Interface Guidelines it bundles | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills/tree/18e8440f8e9eebe072fe1617bf19af957e942a97/skills/web-design-guidelines) at `18e8440` (2026-12-11); `references/command.md` from [vercel-labs/web-interface-guidelines](https://github.com/vercel-labs/web-interface-guidelines/blob/434b7f91364665f2f733b310ec54809bf8f37937/command.md) at `434b7f9`, SHA-256 `d246b026…0234` as the skill pins it | MIT, `web-design-guidelines/LICENSE` (© 2025 Vercel Labs). agent-skills states MIT in its README and has no LICENSE file. |
| `react-best-practices/` | Vercel's React and Next.js performance rules (1.0.0), `SKILL.md` and `REFERENCE.md` unchanged. The `rules/` folder is left out: `REFERENCE.md` holds every rule. | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills/tree/18e8440f8e9eebe072fe1617bf19af957e942a97/skills/react-best-practices) at `18e8440` | MIT, as its frontmatter and the repo's README state |
| `design-taste/` | The rules of tasteskill 2.5.1 that hold without its kit and scripts, rewritten for this environment; `references/copy-tells.md` unchanged | `design-taste-frontend` 2.5.1 by Leonxlnx | MIT, `design-taste/LICENSE` (© 2026 Leonxlnx) |

Left out on purpose:

- **shadcn's skill** (shadcn-ui/ui `skills/shadcn`, MIT). It drives the `shadcn` CLI against ui.shadcn.com, which the guest can't reach, and the starter has no components.json yet. Add it when the starter ships shadcn components.
- **Next.js's own docs** are not copied here. They already ship with Next.js at `node_modules/next/dist/docs/` (MIT), and the bake keeps them.
- **tasteskill's scripts, assets and browser gate.** They need Chrome, ffmpeg and Claude Code hooks.

Visitors turn guides off and add their own in Settings → Skills (`src/skillsCatalog.ts`). Added ones go to `~/.factory/skills/user/<name>/` and stay in the browser's IndexedDB too, so a fresh disk gets them back on boot. The agent's prompt lists only the guides that are on, one line each, and `read_file` refuses the rest.

To update one, fetch the new commit, copy the files over unchanged, update the row above and rebake.
