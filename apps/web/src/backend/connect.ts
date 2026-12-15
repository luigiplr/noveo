// Backend in one step: links the open project to a Supabase or Neon project, puts its variables in
// .env.local (src/envFile.ts; .gitignore keeps it out of commits), sets up
// the Supabase packages and client files, and gives the agent its line and run_sql.
// Tokens are this browser's (IndexedDB, ./credential.ts), pasted or from a sign-in (./oauth.ts);
// the link is per project.
import { kv } from "@/ui/kv";
import { exec, openProjectId, readFile, writeFile } from "@/linux";
import { setEnv as writeEnv } from "@/envFile";
import type { HostTool } from "@/tools/types";
import { backends } from "./registry";
import { freshToken, storeCredential } from "./credential";
import { ENV_NAMES, envFor, migrationPath, rowsText, SUPABASE_FILES, SUPABASE_PACKAGES, tabLink, type BackendLink, type BackendProvider } from "./format";

import { BACKEND_EVENT, readLink } from "./link";
import { CREATE_TRACKING, TRACKING_TABLE } from "@/deploy/migrationsPlan";

export { BACKEND_EVENT };
const linkKey = (project: string) => `backend.link.${project}`;
const project = () => openProjectId() ?? "default";
const changed = () => window.dispatchEvent(new Event(BACKEND_EVENT));

/** The provider's token ("" without one): a sign-in's renewed first (./credential.ts). Never throws. */
export const savedToken = (p: BackendProvider) => freshToken(p).catch(() => "");
/** Keeps a pasted token; an empty one forgets the token or sign-in. */
export async function saveToken(p: BackendProvider, token: string) {
  await storeCredential(p, token);
  changed();
}

/** The open project's backend, or null. */
export const currentLink = (p = project()) => readLink(p);

/** Steps the card shows while it connects. */
export type Step = (text: string) => void;

async function setEnv(vars: Record<string, string>) {
  await writeEnv(vars);
  // .env.local stays out of Git, even on an older disk where no repository was set up yet.
  const { withIgnores } = await import("@/gitHistory");
  const ignores = withIgnores(await readFile(".gitignore"));
  if (ignores !== null) await writeFile(".gitignore", ignores);
}

/** Whether package.json already lists every one of these packages. */
async function hasPackages(pkgs: string[]): Promise<boolean> {
  try {
    const pkg = JSON.parse((await readFile("package.json")) ?? "{}") as { dependencies?: Record<string, string> };
    return pkgs.every((p) => pkg.dependencies?.[p.slice(0, p.lastIndexOf("@"))]);
  } catch {
    return false;
  }
}

export async function connectSupabase(token: string, link: BackendLink, step: Step, signal?: AbortSignal): Promise<void> {
  const { supabaseAnonKey } = await import("./supabase");
  step("Waiting for the project");
  const anon = await supabaseAnonKey(token, link.id, signal);
  step("Adding the keys");
  await setEnv(envFor(link, anon));
  await kv.set(linkKey(project()), { ...link, anonKey: anon });
  changed();
  for (const [path, text] of Object.entries(SUPABASE_FILES)) if ((await readFile(path)) === null) await writeFile(path, text);
  if (!(await hasPackages(SUPABASE_PACKAGES))) {
    step("Installing Supabase");
    // The disk's package manager: bun on newer disks, pnpm before (src/db/guestDb.ts does the same).
    const pkgs = SUPABASE_PACKAGES.join(" ");
    const r = await exec(`if command -v bun >/dev/null 2>&1; then bun add --exact ${pkgs}; else pnpm add --save-exact --reporter=append-only ${pkgs}; fi 2>&1 | tail -15`, 300_000, signal);
    if (r.code !== 0) throw new Error(`Connected, but Supabase didn't install:\n${r.output.slice(-600)}`);
  }
}

export async function connectNeon(token: string, link: Omit<BackendLink, "databaseUrl">, step: Step): Promise<void> {
  const { neonDatabaseUrl } = await import("./neon");
  step("Getting the connection string");
  const databaseUrl = await neonDatabaseUrl(token, link.id);
  const full = { ...link, databaseUrl };
  step("Adding it to the project");
  await setEnv(envFor(full));
  await kv.set(linkKey(project()), full);
  // Deploys set the live site's DATABASE_URL from Deploy's own field (src/deploy/store.ts): fill it when empty.
  const { projectSecrets } = await import("@/deploy/store");
  const id = openProjectId();
  if (id && !(await projectSecrets.get(id)).databaseUrl) await projectSecrets.set(id, { databaseUrl });
  changed();
}

/** Takes the project's backend variables out of .env.local and forgets the link. The provider's project stays. */
export async function disconnect(): Promise<void> {
  const link = await currentLink();
  if (!link) return;
  await setEnv(Object.fromEntries((backends.get(link.provider)?.envNames ?? ENV_NAMES[link.provider] ?? []).map((n) => [n, ""])));
  const id = openProjectId();
  if (link.databaseUrl && id) {
    const { projectSecrets } = await import("@/deploy/store");
    if ((await projectSecrets.get(id)).databaseUrl === link.databaseUrl) await projectSecrets.set(id, {});
  }
  await kv.del(linkKey(project()));
  changed();
}

/** The agent's line (src/agent.ts); empty with no backend. */
export const backendPrompt = async () => {
  const link = await currentLink();
  return link ? (backends.get(link.provider)?.line(link) ?? "") : "";
};

/** run_sql, only while a backend is connected, and only ever on that project. */
export async function backendTools(fileChanged: (path: string) => void): Promise<HostTool[]> {
  const link = await currentLink();
  const backend = link && backends.get(link.provider);
  if (!link || !backend) return [];
  return [{
    name: "run_sql",
    description: backend.sql.description,
    idempotent: false,
    inputSchema: {
      type: "object",
      properties: {
        sql: { type: "string" },
        name: { type: "string", description: "For a schema change: a few words, e.g. \"add todos\"." },
      },
      required: ["sql"],
    },
    async execute({ sql, name }: { sql: string; name?: string }) {
      const now = await currentLink();
      if (!now || now.provider !== link.provider || now.id !== link.id) return "That backend isn't connected any more.";
      const text = String(sql ?? "").trim();
      if (!text) return "No SQL given.";
      const token = await savedToken(now.provider);
      // The tab's database: Development's own while the tab uses it, else the linked one.
      const db = tabLink(now);
      const rows = await backend.sql.run(db, token, text);
      // Saved once it has run, so a failed change leaves no file behind.
      let saved = "";
      if (name?.trim()) {
        const path = migrationPath(backend.sql.migrations, name);
        await writeFile(path, text + "\n");
        fileChanged(path);
        saved = `Saved ${path}.\n`;
        // Counted as applied on this database, so publishing (src/deploy/data.ts) doesn't run it again.
        const file = path.slice(path.lastIndexOf("/") + 1).replace(/'/g, "''");
        await backend.sql.run(db, token, CREATE_TRACKING).then(() => backend.sql.run(db, token, `insert into ${TRACKING_TABLE} (name) values ('${file}') on conflict do nothing`)).catch(() => {});
      }
      return saved + rowsText(rows);
    },
  }];
}
