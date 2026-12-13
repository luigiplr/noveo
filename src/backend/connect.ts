// Backend in one step: links the open project to a Supabase or Neon project, puts its variables in
// .env.local through the project's secrets (src/secrets.ts: IndexedDB, and a file in guest
// memory that .env.local links to, so nothing lands in the project's files or commits), sets up
// the Supabase packages and client files, and gives the agent its line and run_sql.
// Tokens are this browser's (IndexedDB), like GitHub's; the link is per project.
import { kv } from "@/ui/kv";
import { exec, openProjectId, readFile, writeFile } from "@/linux";
import { setSecret } from "@/secrets";
import type { HostTool } from "@/tools/types";
import { backendLine, ENV_NAMES, envFor, migrationPath, rowsText, SUPABASE_FILES, SUPABASE_PACKAGES, type BackendLink, type BackendProvider } from "./format";

export const BACKEND_EVENT = "noveo:backend";
const tokenKey = (p: BackendProvider) => `backend.token.${p}`;
const linkKey = (project: string) => `backend.link.${project}`;
const project = () => openProjectId() ?? "default";
const changed = () => window.dispatchEvent(new Event(BACKEND_EVENT));

export const savedToken = (p: BackendProvider) => kv.get<string>(tokenKey(p)).then((t) => t ?? "").catch(() => "");
export async function saveToken(p: BackendProvider, token: string) {
  if (token.trim()) await kv.set(tokenKey(p), token.trim());
  else await kv.del(tokenKey(p));
  changed();
}

/** The open project's backend, or null. */
export const currentLink = (p = project()) => kv.get<BackendLink>(linkKey(p)).then((l) => l ?? null).catch(() => null);

/** Steps the card shows while it connects. */
export type Step = (text: string) => void;

async function setEnv(vars: Record<string, string>) {
  for (const [name, value] of Object.entries(vars)) await setSecret(name, value);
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
  await kv.set(linkKey(project()), link);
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
  await setEnv(Object.fromEntries(ENV_NAMES[link.provider].map((n) => [n, ""])));
  const id = openProjectId();
  if (link.databaseUrl && id) {
    const { projectSecrets } = await import("@/deploy/store");
    if ((await projectSecrets.get(id)).databaseUrl === link.databaseUrl) await projectSecrets.set(id, {});
  }
  await kv.del(linkKey(project()));
  changed();
}

/** The agent's line (src/agent.ts); empty with no backend. */
export const backendPrompt = async () => backendLine(await currentLink());

/** run_sql, only while a backend is connected, and only ever on that project. */
export async function backendTools(fileChanged: (path: string) => void): Promise<HostTool[]> {
  const link = await currentLink();
  if (!link) return [];
  const supabase = link.provider === "supabase";
  return [{
    name: "run_sql",
    description: supabase
      ? "Runs SQL on the connected Supabase project's database as its owner and returns the rows. With name, it also saves the SQL as supabase/migrations/<timestamp>_<name>.sql once it has run: use that for every schema change (tables, policies, functions). Several statements may go in one call."
      : "Runs one SQL statement on the connected Neon database and returns the rows. With name, it also saves the SQL as db/migrations/<timestamp>_<name>.sql once it has run: use that for every schema change. One statement per call.",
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
      const rows = supabase
        ? await (await import("./supabase")).supabaseQuery(await savedToken("supabase"), now.id, text)
        : await (await import("./neon")).neonQuery(now.databaseUrl ?? "", text);
      // Saved once it has run, so a failed change leaves no file behind.
      let saved = "";
      if (name?.trim()) {
        const path = migrationPath(supabase ? "supabase/migrations" : "db/migrations", name);
        await writeFile(path, text + "\n");
        fileChanged(path);
        saved = `Saved ${path}.\n`;
      }
      return saved + rowsText(rows);
    },
  }];
}
