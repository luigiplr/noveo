---
name: nextjs
description: Where to check Next.js 16 and React 19 before using an API you are unsure of. NOTES.md for the traps, the docs bundled with this exact Next.js, and Vercel's React performance rules.
---

# Next.js here

Your training predates this Next.js (16.4). Check before you guess:

1. **`NOTES.md`** at the app's root lists the traps that break most often (async params, proxy.js, Tailwind v4 renames, fonts offline).
2. **The bundled docs** match the installed version exactly: `node_modules/next/dist/docs/01-app/`.
   - Find a page: `grep -ril "<topic>" node_modules/next/dist/docs/01-app | head`
   - Read it with read_file. Useful ones:
     - `01-getting-started/05-server-and-client-components.md`
     - `01-getting-started/06-fetching-data.md`, `07-mutating-data.md`, `08-caching.md`
     - `01-getting-started/13-fonts.md`, `12-images.md`, `14-metadata-and-og-images.md`, `16-proxy.md`
     - `02-guides/forms.md`, `02-guides/server-actions.md`
     - `03-api-reference/04-functions/<name>.md` (cookies, headers, redirect, revalidatePath, updateTag…)
     - `03-api-reference/03-file-conventions/<name>.md` (page, layout, route, loading, error, proxy…)
   - `search_docs` covers the same Next.js pages plus React, shadcn/ui and Tailwind v4.
3. **Performance and review:** `~/.factory/skills/vercel-react-best-practices/SKILL.md` (Vercel). Every rule is in `REFERENCE.md` next to it (and one file each in `rules/`), so grep there for the rule's title (`grep -n "Promise.all" ~/.factory/skills/vercel-react-best-practices/REFERENCE.md`) and don't read the whole file (108 KB). The React Compiler is on here, so skip its manual-memo advice (`rerender-memo` and the like).
