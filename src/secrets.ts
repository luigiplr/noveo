// The app's secrets (API keys, passwords) the user gives the agent through ask_user's secret
// field. They are kept per project in this browser's IndexedDB and reach the app only at run
// time: .env.local in the app folder is a link to a file in /tmp (guest memory, not the
// disk), written from IndexedDB whenever the project opens or a secret changes. So they never
// land in the project's files, its saved tar, its commits (.gitignore keeps .env*.local out
// too) or the Files pane, and tool output that would show a value is redacted. The model sees
// names only (list_secrets).
import { APP_DIR, guestExec, holdSnapshots, openProjectId } from "./linux";
import { kv } from "./ui/kv";
import { envLine, parseEnv, redactWith } from "./secretsFormat";

export const SECRET_NAME = /^[A-Z][A-Z0-9_]{0,63}$/;
const key = (project: string) => `secrets.${project}`;
const project = () => openProjectId() ?? "default";
/** In guest memory (tmpfs): gone when Linux stops, written again when the project opens. */
const RUNTIME = (p: string) => `/tmp/noveo-env/${p.replace(/[^\w-]/g, "_")}.env`;

let values: string[] = []; // for redaction, longest first

async function load(p = project()): Promise<Record<string, string>> {
  return (await kv.get<Record<string, string>>(key(p)).catch(() => undefined)) ?? {};
}

function remember(all: Record<string, string>) {
  values = Object.values(all).filter((v) => v.length >= 4).sort((a, b) => b.length - a.length);
}

/** The project's secret names, never their values. */
export async function secretNames(): Promise<string[]> {
  return Object.keys(await load()).sort();
}

/** Saves one secret for the open project and puts it in .env.local. An empty value removes it. */
export async function setSecret(name: string, value: string): Promise<void> {
  if (!SECRET_NAME.test(name)) throw new Error(`${name} isn't a valid variable name (A-Z, 0-9 and _).`);
  const p = project();
  const all = await load(p);
  if (value) all[name] = value; else delete all[name];
  await kv.set(key(p), all);
  await writeEnv(p, all);
  // The last one removed: writeEnv has nothing to write, so the old file and its link go here.
  if (!Object.keys(all).length) await guestExec("sh", ["-c", 'rm -f "$1"; if [ -L "$2/.env.local" ]; then rm -f "$2/.env.local"; fi', "sh", RUNTIME(p), APP_DIR]);
}

export async function dropSecrets(p: string) {
  await kv.del(key(p)).catch(() => {});
}

/**
 * Writes the open project's secrets to guest memory and links .env.local to them (next dev
 * reloads env files when they change). With no secrets there is nothing to link.
 */
export async function writeEnv(p = project(), all?: Record<string, string>): Promise<void> {
  all ??= await load(p);
  // A .env.local that is a plain file (written by hand, or imported with the project): its
  // variables move into the project's secrets, so the link can take its place without losing them.
  const own = await guestExec("sh", ["-c", 'test -f "$1" && ! -L "$1" && cat "$1"', "sh", `${APP_DIR}/.env.local`]);
  if (own.exitCode === 0) {
    const adopted = parseEnv(new TextDecoder().decode(own.stdout));
    const added = Object.keys(adopted).filter((k) => !(k in all!));
    if (added.length) { for (const k of added) all[k] = adopted[k]; await kv.set(key(p), all); }
  }
  remember(all);
  const names = Object.keys(all);
  if (!names.length) return;
  holdSnapshots(); // a snapshot would save them with the guest's memory
  const text = `# Written by Noveo from this browser at run time. Not part of the project.\n${names.sort().map((n) => envLine(n, all![n])).join("\n")}\n`;
  const file = RUNTIME(p);
  const r = await guestExec("sh", ["-c", 'umask 077 && mkdir -p "$(dirname "$1")" && cat > "$1" && ln -sfn "$1" "$2/.env.local"', "sh", file, APP_DIR], { input: text });
  if (r.exitCode !== 0) throw new Error("Couldn't put the secrets in place.");
}

/** On opening a project: its secrets in place (and known to redact). */
export const openSecrets = () => writeEnv().catch((e) => console.warn("[secrets] could not write .env.local:", (e as Error).message));

/** Tool output with any secret value replaced by a marker. */
export const redact = (text: string) => redactWith(values, text);
