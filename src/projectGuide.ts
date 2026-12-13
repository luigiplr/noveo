// The starter project's AGENTS.md: about the project only, the way a real repository's reads.
// Where the project runs (Linux in the tab, the preview, next dev's care, logs, the guides) is
// the harness's to say: the chat agent's system prompt (src/agent.ts) and fx's user-level
// guide (src/ui/fxEnvironment.ts). scripts/bake-disk.mjs writes this into the starter;
// migrateGuide() replaces the older, harness-flavoured one in projects made before.

export const PROJECT_AGENTS_MD = `# App

A Next.js 16 app: App Router, React 19, JavaScript (.jsx), Tailwind CSS v4.

## Commands

- \`bun dev\`: the dev server (Turbopack).
- \`bun add <pkg>\` adds a dependency. bun is the package manager; \`npm\`, \`pnpm\` and \`yarn\` map onto it. JSR packages install as \`bun add @jsr/<scope>__<name>\` (e.g. \`@jsr/std__path\`).

## Conventions

- Routes live in \`app/**/page.jsx\`, with layouts, \`loading.jsx\`, \`error.jsx\` and route handlers (\`app/**/route.js\`). Server components by default; add \`"use client"\` where a component needs state or effects.
- The React Compiler is on: write plain components, without manual \`useMemo\` or \`useCallback\`.
- Style with Tailwind utility classes. \`app/globals.css\` starts with \`@import "tailwindcss"\`; put theme tokens there with \`@theme\`.
- Icons come from \`lucide-react\`. Fonts are the \`@fontsource\` packages listed in DESIGN.md.
- DESIGN.md holds the design rules. NOTES.md has notes on this Next.js version.
- Keep \`next.config.mjs\` as it is.
- Prefer small, complete files.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in \`node_modules/next/dist/docs/\` (resolved from this file's directory; in monorepos the \`next\` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by \`next dev\` — verify at \`node_modules/next/dist/server/lib/generate-agent-files.js\`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
`;

/** The guide earlier bakes wrote: it opened with the harness's environment, not the project. */
export const isHarnessGuide = (text: string | null) => !!text && text.startsWith("# This environment\n");

/**
 * Replaces the older guide in the open project and in the starter copy it is compared with
 * (both, so the project doesn't read as changed). A guide the user wrote is left alone.
 */
export async function migrateGuide(read: (path: string) => Promise<string | null>, write: (path: string, text: string) => Promise<void>) {
  // The starter first: the project is compared with it, and must not read as changed in between.
  for (const path of ["/home/user/.factory/starter/AGENTS.md", "/home/user/app/AGENTS.md"]) {
    if (isHarnessGuide(await read(path).catch(() => null))) await write(path, PROJECT_AGENTS_MD).catch(() => {});
  }
}
