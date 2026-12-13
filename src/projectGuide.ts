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

// --- project instructions -----------------------------------------------------------------
// The person's "Project instructions" (src/projectInstructions.ts keeps them with the project)
// are also written into its AGENTS.md between these markers, so fx in the terminal reads them
// too. Only the text between the markers is ours: the rest of the file stays as it is.
const BEGIN = "<!-- BEGIN:project-instructions -->";
const END = "<!-- END:project-instructions -->";
const HEADING = "## Project instructions";
const SECTION = new RegExp(`\\n*${BEGIN}[\\s\\S]*?${END}\\n?`);

/** The instructions in an AGENTS.md's section, or null when it has none. */
export function instructionsIn(md: string): string | null {
  const at = md.indexOf(BEGIN), end = md.indexOf(END, at);
  if (at < 0 || end < 0) return null;
  return md.slice(at + BEGIN.length, end).trim().replace(new RegExp(`^${HEADING}\\s*`), "").trim();
}

/** An AGENTS.md with its section set to `text` (taken out when `text` is empty), before next dev's block if there is one. */
export function withInstructions(md: string, text: string): string {
  const rest = md.replace(SECTION, "\n");
  const body = text.trim();
  if (!body) return rest.replace(/\n{3,}/g, "\n\n");
  const section = `${BEGIN}\n${HEADING}\n\n${body}\n\n${END}\n`;
  const next = rest.indexOf("<!-- BEGIN:nextjs-agent-rules -->");
  const out = next >= 0
    ? `${rest.slice(0, next).trimEnd()}\n\n${section}\n${rest.slice(next)}`
    : `${rest.trimEnd()}\n\n${section}`;
  return out.replace(/^\n+/, "");
}

/** The most of the instructions the chat agent gets in its prompt (UTF-8 bytes). */
export const INSTRUCTIONS_CAP = 4096;

/** The instructions as a block of the chat agent's prompt: capped, with a note when cut. */
export function instructionsPrompt(text: string): string {
  const body = text.trim();
  if (!body) return "";
  const bytes = new TextEncoder().encode(body);
  const cut = bytes.length > INSTRUCTIONS_CAP;
  const shown = cut ? new TextDecoder().decode(bytes.slice(0, INSTRUCTIONS_CAP)).replace(/�+$/, "").trimEnd() : body;
  return `Project instructions from the user. Follow them in this project.\n${shown}${cut ? "\n(Cut here; the whole text is in AGENTS.md.)" : ""}`;
}
