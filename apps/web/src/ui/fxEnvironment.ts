// What fx (the terminal agent) knows about where it runs: its user-level guide, a real
// ~/.fx/AGENTS.md on the guest (outside the project), the way a developer's own machine has one.
// The CLI harnesses get the same guide at their own user-level paths (installCliGuide). The project's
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
- The network works as usual: \`bun add <pkg>\` (bun is the package manager; \`npm\`, \`pnpm\` and \`yarn\` map onto it; JSR as \`bun add @jsr/<scope>__<name>\`), \`curl\`, \`git\` and \`fetch()\` take ordinary https:// addresses. There is no Node: run scripts with \`bun\` (\`bun script.js\`, \`bun -e\`), and a package's CLI with \`bun --bun <bin>\` or \`bunx\`. Prefer what is installed. A site that blocks browser requests fails with one line saying so; don't retry it.
- This Linux is small: emulated in a browser tab, with a few CPUs and about 2 GB of memory shared with the dev server, no GPU and no display (\`nproc\`, \`free -m\`). Don't run browsers or browser automation (Playwright, Puppeteer, Chromium), Docker, emulators or a production build (\`next build\`) to check your work: they don't fit, or take many minutes. Check with the preview (curl it), the logs and a type check of what you changed, one command at a time, and never start a second dev server.
- Prefer local images over third-party hotlinks. Download ordinary images (up to 20 MiB) into the project (public/images/ in Next.js; the kind's guide says where elsewhere) and use the local file; this keeps working after deployment. A paired Noveo Relay routes that download through the visitor's computer, which also avoids Referer-based hotlink blocks. For a massive image over 20 MiB, /preview-image?url=... is a session-only proxy fallback for a plain <img>, up to 100 MiB.

## Noveo's tools

- Noveo's own tools are the \`noveo\` MCP server: the preview (check_preview, get_window_state, click, console_messages…), diagnostics, the database, versions, publish, web search and the framework's docs. The user's connections and plugins are MCP servers beside it.
- Without an MCP client, use them from the shell: \`noveo-mcp list\`, \`noveo-mcp tools noveo\`, \`noveo-mcp call noveo check_preview '{}'\`. \`noveo-mcp tools <server>\` prints the server's instructions and every tool with its arguments in one page: read it whole, once, then call. A failed call prints that tool's arguments. An image a tool returns is saved under /tmp/noveo-mcp, and the output gives its path.
- Before building a specialised capability from scratch (3D models, diagrams, a service's API), check the plugins: \`noveo-mcp list\` shows the installed ones after \`noveo\`; use one that fits. If none does, \`noveo-mcp call noveo find_plugins '{"query":"…"}'\` searches the plugin hub, and suggest_plugin offers one to the user before you build.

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

/** Each CLI harness's user-level instructions file, where it reads the guide above. */
const CLI_GUIDES = {
  claude: "/home/user/.claude/CLAUDE.md",
  codex: "/home/user/.codex/AGENTS.md",
  opencode: "/home/user/.config/opencode/AGENTS.md",
  pi: "/home/user/.pi/agent/AGENTS.md",
} as const;

/** Before a CLI starts: the machine's guide as its user-level instructions (when missing or ours). */
export async function installCliGuide(id: keyof typeof CLI_GUIDES) {
  const path = CLI_GUIDES[id];
  const mine = await cat(path);
  if (mine !== FX_ENVIRONMENT && (mine === null || mine.startsWith("# This machine\n"))) await put(path, FX_ENVIRONMENT);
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
