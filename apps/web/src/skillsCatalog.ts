// Every guide the agent can read (Settings → Skills): the ones baked into the image
// (packages/guest/skills, ~/.factory/skills/<name>) and the ones the user adds
// (~/.factory/skills/user/<name>). Which are on is saved per browser (src/ui/kv.ts), and so
// are the added ones' files, so a fresh disk gets them back on boot (syncUserSkills). The
// agent's prompt lists only the guides that are on (guidesPrompt), and read_file refuses the
// rest (src/skills.ts).
import { parse as parseYaml } from "yaml";
import { guestExec, linuxBooted } from "./linux";
import { kv } from "./ui/kv";
import { targetOf } from "./targets";

export const SKILLS_DIR = "/home/user/.factory/skills";

export type SkillSource =
  | { kind: "builtin"; label: string; url?: string }
  | { kind: "github"; url: string; repo: string; ref: string }
  | { kind: "upload"; file: string }
  | { kind: "made" }
  /** Served by an MCP server: a connection in Settings, or an extension (src/mcp/skillHub.ts). */
  | { kind: "mcp"; label: string; via: "connection" | "extension"; key: string };

export type Skill = {
  /** The folder under ~/.factory/skills: "design", or "user/<name>" for an added one; "mcp/<server>/<name>" for a server's. */
  id: string;
  /** Its SKILL.md as an MCP skill resource (read_skill reads it; src/mcp/skillsServer.ts serves Noveo's). */
  uri: string;
  name: string;
  description: string;
  /** One short line for the agent's index. */
  hint: string;
  license?: string;
  source: SkillSource;
  builtIn: boolean;
  enabled: boolean;
};

/** What IndexedDB keeps of an added guide: its files (text) by path inside its folder. */
export type UserSkill = {
  name: string;
  description: string;
  license?: string;
  source: Exclude<SkillSource, { kind: "builtin" }>;
  files: Record<string, string>;
  addedAt: number;
};

// --- frontmatter ---------------------------------------------------------------------------
const FRONTMATTER = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/;

/** A SKILL.md's frontmatter (parsed with yaml) and body. Throws when name or description is missing. */
export function parseSkill(text: string): { name: string; description: string; license?: string; body: string } {
  const m = FRONTMATTER.exec(text);
  if (!m) throw new Error("SKILL.md has no frontmatter. It starts with ---, then name and description.");
  let data: unknown;
  try {
    data = parseYaml(m[1]!);
  } catch (e) {
    throw new Error(`SKILL.md's frontmatter isn't valid YAML: ${(e as Error).message.split("\n")[0]}`, { cause: e });
  }
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const name = typeof d.name === "string" ? d.name.trim() : "";
  const description = typeof d.description === "string" ? d.description.trim() : "";
  if (!name) throw new Error("SKILL.md's frontmatter needs a name.");
  if (!description) throw new Error("SKILL.md's frontmatter needs a description.");
  const license = typeof d.license === "string" ? d.license.trim() : undefined;
  return { name, description, license: license || undefined, body: m[2]! };
}

/** The Agent Skills folder rule: lowercase letters, digits and hyphens, up to 64. */
export const slug = (name: string) =>
  name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 64);

/** The first sentence of a description, cut to about twelve words. */
export function shortHint(description: string, words = 12): string {
  const first = description.split(/(?<=[.!?])\s/)[0]!.trim();
  const w = first.split(/\s+/);
  return w.length <= words ? first.replace(/\.$/, "") : w.slice(0, words).join(" ").replace(/[,;:.]$/, "") + "…";
}

// --- built in ------------------------------------------------------------------------------
// The SKILL.md files of the image's guides, bundled so Settings can list them before Linux is up
// (they are the same files scripts/bake-disk.mjs copies to the disk).
// Declared before builtIns below, which calls noveoSkillUri as the module loads.
/** Noveo's own guides as MCP skills: skill://noveo/<name>/SKILL.md, added ones under user/. */
export const NOVEO_SKILLS = "skill://noveo/";
export function noveoSkillUri(path: string) {
  return `${NOVEO_SKILLS}${path}/SKILL.md`;
}

// Noveo's own (packages/guest/skills) and the published ones pinned in packages/guest/skills-lock.json (pnpm skills:install).
// WordPress's are GPL-2.0-or-later: they go on the disk but stay out of this bundle (AGENTS.md).
const BUNDLED = import.meta.glob<string>(["../../../packages/guest/skills/*/SKILL.md", "../../../packages/guest/.agents/skills/*/SKILL.md", "!../../../packages/guest/.agents/skills/{wordpress-router,wp-*}/SKILL.md"], { query: "?raw", import: "default", eager: true });

/** Where each came from and its licence (packages/guest/skills/README.md), and its line in the agent's index. */
const BUILTIN_META: Record<string, { hint: string; label: string; url?: string; license: string }> = {
  design: { hint: "read once before designing a new app or page, and follow it", label: "Noveo", license: "Apache-2.0" },
  nextjs: { hint: "where to check a Next.js 16 API you're unsure of", label: "Noveo", license: "Apache-2.0" },
  database: { hint: "a local Postgres (PGlite) with Drizzle, and deploying with Supabase or Neon", label: "Noveo", license: "Apache-2.0" },
  sqlite: { hint: "SQLite in the visitor's browser with OPFS, for a client-only app", label: "Noveo", license: "Apache-2.0" },
  figma: { hint: "a Figma frame from figma_frame as the project's components and tokens", label: "Noveo", license: "Apache-2.0" },
  "frontend-design": { hint: "Anthropic's guide to a distinctive visual direction", label: "Anthropic", url: "https://github.com/anthropics/skills/tree/main/skills/frontend-design", license: "Apache-2.0" },
  "web-design-guidelines": { hint: "Vercel's checklist for reviewing UI, accessibility and UX", label: "Vercel", url: "https://github.com/vercel-labs/agent-skills/tree/main/skills/web-design-guidelines", license: "MIT" },
  "vercel-react-best-practices": { hint: "Vercel's React and Next.js performance rules", label: "Vercel", url: "https://github.com/vercel-labs/agent-skills/tree/main/skills/react-best-practices", license: "MIT" },
  "vercel-react-native-skills": { hint: "Vercel's React Native and Expo performance rules", label: "Vercel", url: "https://github.com/vercel-labs/agent-skills/tree/main/skills/react-native-skills", license: "MIT" },
  "expo-overview": { hint: "Expo's own map of its skills: read first for any Expo task", label: "Expo", url: "https://github.com/expo/skills", license: "MIT" },
  "expo-router": { hint: "Expo's guide to Expo Router: layouts, links, tabs, stacks", label: "Expo", url: "https://github.com/expo/skills", license: "MIT" },
  "expo-native-ui": { hint: "Expo's guide to native-feeling UI in React Native", label: "Expo", url: "https://github.com/expo/skills", license: "MIT" },
  "expo-ui": { hint: "Expo's guide to @expo/ui: SwiftUI and Compose sheets and controls", label: "Expo", url: "https://github.com/expo/skills", license: "MIT" },
  "expo-animation": { hint: "Expo's guide to motion: Reanimated, gestures, springs, haptics", label: "Expo", url: "https://github.com/expo/skills", license: "MIT" },
  "svelte-core-bestpractices": { hint: "Svelte's own rules for Svelte 5: runes, events, styling", label: "Svelte", url: "https://github.com/sveltejs/ai-tools", license: "MIT" },
  "antfu-vite": { hint: "Vite config, plugins and SSR, by Anthony Fu", label: "antfu/skills", url: "https://github.com/antfu/skills", license: "MIT" },
  "antfu-nuxt": { hint: "Nuxt routing, data fetching and modules, by Anthony Fu", label: "antfu/skills", url: "https://github.com/antfu/skills", license: "MIT" },
  vue: { hint: "Vue 3 Composition API and reactivity, by Anthony Fu", label: "antfu/skills", url: "https://github.com/antfu/skills", license: "MIT" },
  // One guide per kind of project (src/targets.ts): its docs, conventions and traps here.
  vite: { hint: "Vite 8 here: base path, React or plain HTML, where its docs are", label: "Noveo", license: "Apache-2.0" },
  astro: { hint: "Astro 7 here: pages, islands, the base path, where its docs are", label: "Noveo", license: "Apache-2.0" },
  sveltekit: { hint: "SvelteKit and Svelte 5 runes here: routes, load, actions, docs", label: "Noveo", license: "Apache-2.0" },
  nuxt: { hint: "Nuxt 4 here: app/ layout, data fetching, server routes, docs", label: "Noveo", license: "Apache-2.0" },
  "react-router": { hint: "React Router 8 framework mode: routes, loaders, actions, docs", label: "Noveo", license: "Apache-2.0" },
  expo: { hint: "Expo SDK 58 here: screens, native UI, the web preview, EAS", label: "Noveo", license: "Apache-2.0" },
  wordpress: { hint: "WordPress here: plugins, block themes, wp eval, standards, docs", label: "Noveo", license: "Apache-2.0" },
};

const builtIns: Array<Omit<Skill, "enabled"> & { text: string }> = Object.entries(BUNDLED)
  .map(([path, text]) => {
    const id = path.split("/").at(-2)!;
    const meta = BUILTIN_META[id];
    let fm: ReturnType<typeof parseSkill> | null = null;
    try { fm = parseSkill(text); } catch { /* listed by folder name */ }
    return {
      id,
      uri: noveoSkillUri(fm?.name ?? id),
      name: fm?.name ?? id,
      description: fm?.description ?? "",
      hint: meta?.hint ?? shortHint(fm?.description ?? id),
      license: meta?.license ?? fm?.license,
      source: { kind: "builtin" as const, label: meta?.label ?? "Noveo", url: meta?.url },
      builtIn: true,
      text,
    };
  })
  .sort((a, b) => order(a.id) - order(b.id) || a.id.localeCompare(b.id));
function order(id: string) { const i = Object.keys(BUILTIN_META).indexOf(id); return i < 0 ? 99 : i; }

// --- state -----------------------------------------------------------------------------------
const DISABLED_KEY = "skills.disabled";
const USER_KEY = "skills.user";

let disabled = new Set<string>();
let users: UserSkill[] = [];
let version = 0;
const listeners = new Set<() => void>();
const changed = () => { version++; for (const l of listeners) l(); };

const ready: Promise<void> = Promise.all([
  kv.get<string[]>(DISABLED_KEY).catch(() => undefined),
  kv.get<UserSkill[]>(USER_KEY).catch(() => undefined),
]).then(([d, u]) => {
  disabled = new Set(d ?? []);
  users = u ?? [];
  changed();
});
// Installed packages' skills (src/plugins/activate.ts) are listed once the saved state is in; a
// slow or failed start holds nothing up for more than a few seconds.
const withPackages: Promise<void> = ready.then(() => Promise.race([
  import("./plugins/activate").then((m) => m.activatePlugins()),
  new Promise<void>((r) => setTimeout(r, 4000)),
])).catch((e) => console.warn("[skills] packages:", e));
export const skillsReady = () => withPackages;

export const onSkillsChange = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
/** Bumps on every change (useSyncExternalStore's snapshot). */
export const skillsVersion = () => version;

// Skills served by MCP servers (connections, extensions), as src/mcp/skillHub.ts last listed them.
const remote = new Map<string, Skill[]>();

/** Lists (or, with no skills, clears) what one MCP server serves. The on/off setting applies by id. */
export function setRemoteSkills(source: Extract<SkillSource, { kind: "mcp" }>, skills: Array<{ uri: string; name: string; description: string; license?: string }>) {
  if (!skills.length) remote.delete(source.key);
  else remote.set(source.key, skills.map((s) => ({
    id: `mcp/${source.key}/${s.name}`, uri: s.uri, name: s.name, description: s.description, hint: shortHint(s.description),
    license: s.license, source, builtIn: false, enabled: true,
  })));
  changed();
}

/** Every guide, built-in first, then added ones in the order they were added, then servers'. */
export function listSkills(): Skill[] {
  return [
    ...builtIns.map(({ text: _t, ...s }) => ({ ...s, enabled: !disabled.has(s.id) })),
    ...users.map((u) => ({
      id: `user/${u.name}`,
      uri: noveoSkillUri(`user/${u.name}`),
      name: u.name,
      description: u.description,
      hint: shortHint(u.description),
      license: u.license,
      source: u.source,
      builtIn: false,
      enabled: !disabled.has(`user/${u.name}`),
    })),
    ...[...remote.values()].flat().map((s) => ({ ...s, enabled: !disabled.has(s.id) })),
  ];
}


/** An added guide's files, by path inside its folder. */
export async function userSkillFiles(name: string): Promise<Record<string, string> | null> {
  await ready;
  return users.find((u) => u.name === name)?.files ?? null;
}

/** The guide a path under ~/.factory/skills belongs to ("design", "user/x"), or null for README.md and the like. */
export function skillIdOf(rel: string): string | null {
  const parts = rel.split("/").filter(Boolean);
  if (parts[0] === "user") return parts.length >= 3 ? `user/${parts[1]}` : null;
  return parts.length >= 2 ? parts[0]! : null;
}

export async function isSkillEnabled(id: string) {
  await ready;
  return !disabled.has(id);
}

export async function setSkillEnabled(id: string, on: boolean) {
  await ready;
  disabled = new Set(disabled);
  if (on) disabled.delete(id); else disabled.add(id);
  changed();
  await kv.set(DISABLED_KEY, [...disabled]);
}

/** A guide's SKILL.md: bundled for a built-in one, from IndexedDB for an added one. */
export function skillText(id: string): string | null {
  if (id.startsWith("user/")) return users.find((u) => `user/${u.name}` === id)?.files["SKILL.md"] ?? null;
  return builtIns.find((s) => s.id === id)?.text ?? null;
}

/** The built-in guides' SKILL.md files, by folder, as bundled with the page. */
export const bundledGuides = (): Record<string, string> => Object.fromEntries(builtIns.map((s) => [s.id, s.text]));

/** An added guide's file, from IndexedDB (rel is the path inside ~/.factory/skills). */
export async function userSkillFile(rel: string): Promise<string | null> {
  await ready;
  const [, name, ...rest] = rel.split("/");
  return users.find((u) => u.name === name)?.files[rest.join("/")] ?? null;
}

/**
 * The agent's index of the guides that are on: one short line each. Empty when none are. With a
 * project kind, the built-in guides are the ones that fit it (src/targets.ts); added ones always show.
 */
export async function guidesPrompt(kind?: string): Promise<string> {
  await withPackages;
  const fits = kind === undefined ? null : new Set(targetOf(kind).guides);
  const on = listSkills().filter((s) => s.enabled && (!fits || !s.builtIn || fits.has(s.id)));
  if (!on.length) return "";
  return [
    "Guides (read_skill the uri when one fits the task; Settings turns them on and off):",
    ...on.map((s) => `- ${s.name}: ${s.hint}. ${s.uri}`),
  ].join("\n");
}

// --- added guides ----------------------------------------------------------------------------
const MAX_FILES = 200;
const MAX_BYTES = 2 * 2 ** 20;

/** Checks a guide before it is added; returns it named by its slug. */
export function prepareSkill(files: Record<string, string>, source: UserSkill["source"], licenseHint?: string): UserSkill {
  const main = files["SKILL.md"];
  if (main === undefined) throw new Error("There's no SKILL.md in it.");
  const fm = parseSkill(main);
  const name = slug(fm.name);
  if (!name) throw new Error("The skill's name needs letters or digits.");
  if (fm.description.length > 1024) throw new Error("The description is longer than 1,024 characters.");
  const paths = Object.keys(files);
  if (paths.length > MAX_FILES) throw new Error(`It has ${paths.length} files. The most is ${MAX_FILES}.`);
  if (paths.some((p) => p.split("/").some((s) => s === ".." || s === "") || p.startsWith("/"))) throw new Error("A file in it has a path outside its folder.");
  const bytes = Object.values(files).reduce((n, f) => n + f.length, 0);
  if (bytes > MAX_BYTES) throw new Error("It's larger than 2 MB.");
  return { name, description: fm.description, license: fm.license ?? licenseHint, source, files, addedAt: Date.now() };
}

/** Whether an added guide already has this name. */
export const userSkillExists = (name: string) => users.some((u) => u.name === name);

export async function addUserSkill(skill: UserSkill, replace = false) {
  await ready;
  if (!replace && userSkillExists(skill.name)) throw new Error(`You already have a skill called ${skill.name}.`);
  users = [...users.filter((u) => u.name !== skill.name), skill];
  await kv.set(USER_KEY, users);
  changed();
  if (linuxBooted()) await installOne(skill);
}

export async function removeUserSkill(name: string) {
  await ready;
  users = users.filter((u) => u.name !== name);
  disabled = new Set([...disabled].filter((d) => d !== `user/${name}`));
  await Promise.all([kv.set(USER_KEY, users), kv.set(DISABLED_KEY, [...disabled])]);
  changed();
  if (linuxBooted()) await guestExec("rm", ["-rf", `${SKILLS_DIR}/user/${name}`]).catch(() => {});
}

/** Writes a guide's files to ~/.factory/skills/user/<name>, replacing what was there. */
async function installOne(skill: UserSkill) {
  const dir = `${SKILLS_DIR}/user/${skill.name}`;
  await guestExec("sh", ["-c", 'rm -rf "$1" && mkdir -p "$1"', "sh", dir]);
  for (const [path, text] of Object.entries(skill.files)) {
    const r = await guestExec("sh", ["-c", 'mkdir -p "$(dirname "$1")" && cat > "$1"', "sh", `${dir}/${path}`], { input: text });
    if (r.exitCode !== 0) throw new Error(`Couldn't write ${path} to the disk.`);
  }
}

/**
 * After boot: ~/.factory/skills/user holds exactly the added guides. A missing one (a new or
 * reset disk) is written again; one removed while Linux was down goes.
 */
export async function syncUserSkills() {
  await ready;
  const r = await guestExec("sh", ["-c", `mkdir -p ${SKILLS_DIR}/user && ls -1 ${SKILLS_DIR}/user`]);
  const onDisk = new Set(new TextDecoder().decode(r.stdout).split("\n").map((l) => l.trim()).filter(Boolean));
  for (const u of users) {
    if (!onDisk.has(u.name)) await installOne(u).catch((e) => console.warn("[skills] could not install", u.name, e));
    onDisk.delete(u.name);
  }
  for (const stale of onDisk) await guestExec("rm", ["-rf", `${SKILLS_DIR}/user/${stale}`]).catch(() => {});
}
