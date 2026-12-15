// The open project's .env.local: a plain file in the app folder, like any other. Backends,
// extensions and the agent write it; next dev reloads it; .gitignore keeps it out of commits.
import { APP_DIR, guestExec, openProjectId, readFile, writeFile } from "./linux";
import { kv } from "./ui/kv";
import { parseEnv, setEnvText } from "./envFormat";

const FILE = ".env.local";

/** The open project's .env.local variables ({} without one). */
export async function readEnv(): Promise<Record<string, string>> {
  return parseEnv((await readFile(FILE).catch(() => null)) ?? "");
}

/** Sets variables in the open project's .env.local; an empty value removes one. */
export async function setEnv(vars: Record<string, string>): Promise<void> {
  const before = (await readFile(FILE).catch(() => null)) ?? "";
  const after = setEnvText(before, vars);
  if (after !== before) await writeFile(FILE, after);
}

/** The IndexedDB key where Noveo used to keep a project's keys, outside its files. */
const legacyKey = (project: string) => `secrets.${project}`;

/**
 * On opening a project: keys an older Noveo kept in this browser (with .env.local a link to a
 * copy in guest memory) move into a real .env.local, once.
 */
export async function adoptLegacyEnv(): Promise<void> {
  const p = openProjectId() ?? "default";
  const saved = await kv.get<Record<string, string>>(legacyKey(p)).catch(() => undefined);
  if (!saved) return;
  // The old link's target is in /tmp: read it while it's there, then put a plain file in its place.
  const linked = await guestExec("sh", ["-c", 'if [ -L "$1" ]; then cat "$1" 2>/dev/null; rm -f "$1"; fi', "sh", `${APP_DIR}/${FILE}`]);
  const own = parseEnv(new TextDecoder().decode(linked.stdout));
  await setEnv({ ...saved, ...own });
  await kv.del(legacyKey(p));
}

/** Forgets a deleted project's keys from an older Noveo. */
export const dropLegacyEnv = (project: string) => kv.del(legacyKey(project)).catch(() => {});
