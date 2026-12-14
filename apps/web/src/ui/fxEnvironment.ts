// What fx (the terminal agent) knows about where it runs: its user-level guide, a real
// ~/.fx/AGENTS.md on the guest (outside the project), the way a developer's own machine has one. The project's
// AGENTS.md stays about the project (src/projectGuide.ts). The chat agent gets the same facts
// in its system prompt (src/agent.ts).
import { APP_DIR, NEXT_PORT, guestExec } from "@/linux";
import { LOGS_GUIDE } from "./guestLogs";
import { migrateGuide } from "@/projectGuide";

const FX_ENVIRONMENT = `# This machine

- The project is ${APP_DIR}. It runs on Linux inside the user's browser tab (Alpine, aarch64, emulated: correct, but several times slower than a laptop).
- The project's dev server starts with Linux, on port ${NEXT_PORT} under the base path /preview, and the user's preview panel shows it: \`next dev --turbopack\` for a Next.js app (until it answers, the panel renders the app in the browser), the framework's own for a Vite, Astro, SvelteKit, Nuxt, React Router or Expo project (the project's AGENTS.md says which). It hot-reloads every file you save. Don't stop or kill it: the factory restarts it within seconds if it goes down (installing missing packages first). If it stays down, run \`pnpm dev\`. A WordPress project has no dev server: its site runs in the preview, and \`wp\` reaches it.
- \`curl -s localhost:${NEXT_PORT}/preview\` (or /preview/<route>) shows what a page renders.
- ${LOGS_GUIDE}
- The network works as usual: \`bun add <pkg>\` (bun is the package manager; \`npm\`, \`pnpm\` and \`yarn\` map onto it; JSR as \`bun add @jsr/<scope>__<name>\`), \`curl\`, \`git\` and Node's \`fetch()\` take ordinary https:// addresses. Prefer what is installed. A site that blocks browser requests fails with one line saying so; don't retry it.
- Prefer local images over third-party hotlinks. Download ordinary images (up to 20 MiB) into the project (public/images/ in Next.js; the kind's guide says where elsewhere) and use the local file; this keeps working after deployment. A paired Noveo Relay routes that download through the visitor's computer, which also avoids Referer-based hotlink blocks. For a massive image over 20 MiB, /preview-image?url=... is a session-only proxy fallback for a plain <img>, up to 100 MiB.

## Guides (~/.factory/skills)

- Each kind of project has a guide: where its docs are, its conventions here, its traps. Read it before using an API you are unsure of: nextjs (read NOTES.md first), vite (also plain HTML), astro, sveltekit, nuxt, react-router, expo or wordpress, at ~/.factory/skills/<name>/SKILL.md.
- Before designing a new app or page, read ~/.factory/skills/design/SKILL.md.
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
  await installBundledGuides().catch((e) => console.warn("[guides]", e));
  const mine = await cat(FX_GUIDE);
  if (mine !== FX_ENVIRONMENT && (mine === null || mine.startsWith("# This machine\n"))) await put(FX_GUIDE, FX_ENVIRONMENT);
  await migrateGuide(cat, put);
}

/**
 * A built-in guide newer than the disk's bake (its SKILL.md is bundled with the page) is written
 * to ~/.factory/skills, so fx, which reads the files, finds it too. Present ones stay as baked.
 */
async function installBundledGuides() {
  const { SKILLS_DIR, bundledGuides } = await import("@/skillsCatalog");
  const guides = bundledGuides();
  const r = await guestExec("sh", ["-c", 'cd "$1" 2>/dev/null && ls -1', "sh", SKILLS_DIR]);
  const onDisk = new Set(decoder.decode(r.stdout).split("\n").map((l) => l.trim()));
  for (const [id, text] of Object.entries(guides)) {
    if (!onDisk.has(id)) await put(`${SKILLS_DIR}/${id}/SKILL.md`, text);
  }
}
