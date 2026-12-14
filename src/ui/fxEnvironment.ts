// What fx (the terminal agent) knows about where it runs: its user-level guide, a real
// ~/.fx/AGENTS.md on the guest (outside the project), the way a developer's own machine has one. The project's
// AGENTS.md stays about the project (src/projectGuide.ts). The chat agent gets the same facts
// in its system prompt (src/agent.ts).
import { APP_DIR, NEXT_PORT, guestExec } from "@/linux";
import { LOGS_GUIDE } from "./guestLogs";
import { migrateGuide } from "@/projectGuide";

export const FX_ENVIRONMENT = `# This machine

- The project is ${APP_DIR}. It runs on Linux inside the user's browser tab (Alpine, aarch64, emulated: correct, but several times slower than a laptop).
- The project's dev server starts with Linux, on port ${NEXT_PORT} under the base path /preview, and the user's preview panel shows it: \`next dev --turbopack\` for a Next.js app (until it answers, the panel renders the app in the browser), the framework's own for a Vite, Astro, SvelteKit, Nuxt or React Router project (the project's AGENTS.md says which). It hot-reloads every file you save. Don't stop or kill it: the factory restarts it within seconds if it goes down (installing missing packages first). If it stays down, run \`pnpm dev\`. A WordPress project has no dev server: its site runs in the preview, and \`wp\` reaches it.
- \`curl -s localhost:${NEXT_PORT}/preview\` (or /preview/<route>) shows what a page renders.
- Postgres runs in the tab, one database per project, kept in the browser: \`$DATABASE_URL\` (postgres://postgres:postgres@127.0.0.1:5432/postgres) works with any Postgres client or ORM, and \`pg '<sql>'\` runs SQL on it. Prefer it to SQLite files for an app's data.
- ${LOGS_GUIDE}
- The network works as usual: \`bun add <pkg>\` (bun is the package manager; \`npm\`, \`pnpm\` and \`yarn\` map onto it; JSR as \`bun add @jsr/<scope>__<name>\`), \`curl\`, \`git\` and Node's \`fetch()\` take ordinary https:// addresses. Prefer what is installed. A site that blocks browser requests fails with one line saying so; don't retry it.
- Prefer local images over third-party hotlinks. Download ordinary images (up to 20 MiB) into public/images/ and use the local file; this keeps working after deployment. A paired Noveo Relay routes that download through the visitor's computer, which also avoids Referer-based hotlink blocks. For a massive image over 20 MiB, /preview-image?url=... is a session-only proxy fallback for a plain <img>, up to 100 MiB.

## Guides (~/.factory/skills)

- Before designing a new app or page, read ~/.factory/skills/design/SKILL.md.
- Before using a Next.js API you are unsure of, read NOTES.md, then ~/.factory/skills/nextjs/SKILL.md.
- ~/.factory/skills/README.md lists the guides. The user adds their own under ~/.factory/skills/user/.
`;

const decoder = new TextDecoder();
const cat = async (path: string) => {
  const r = await guestExec("sh", ["-c", 'cat "$1" 2>/dev/null', "sh", path]);
  return r.exitCode === 0 ? decoder.decode(r.stdout) : null;
};
/** Writes a file whole: a temp file beside it, renamed over it. */
const put = async (path: string, text: string) => {
  const r = await guestExec("sh", ["-c", 'set -e; mkdir -p "$(dirname "$1")"; cat > "$1.tmp"; mv -f "$1.tmp" "$1"', "sh", path], { input: text });
  if (r.exitCode !== 0) throw new Error(`could not write ${path}`);
};

const FX_GUIDE = "/home/user/.fx/AGENTS.md";
/**
 * The guides where they belong, after boot and after a project opens: fx's at ~/.fx/AGENTS.md
 * (when missing or one of ours; one the user wrote there stays), and the project's AGENTS.md
 * moved off the older, harness-flavoured text (src/projectGuide.ts).
 */
export async function installGuides() {
  const mine = await cat(FX_GUIDE);
  if (mine !== FX_ENVIRONMENT && (mine === null || mine.startsWith("# This machine\n"))) await put(FX_GUIDE, FX_ENVIRONMENT);
  await migrateGuide(cat, put);
}
