// Starts a CLI harness on a pty in the project folder, with the keys saved in this browser's
// settings passed in its environment for that one process. A key is never written to the Linux
// disk: Claude Code reads it through a key helper, Codex through a provider whose env_key names
// it, OpenCode and pi from the environment (src/harness/catalog.ts). The guest's memory then
// holds it, so Linux takes no more snapshots until it restarts, as with the project's own
// secrets (src/secrets.ts).
import { APP_DIR, holdSnapshots, spawnProgram } from "@/linux";
import { configFor, isConfigured, presetOf, type PresetId } from "@/ui/settings";
import { CLIS, PROVIDER_NAME, type CliId } from "./catalog";
import { cliBin } from "./install";

const keyOf = (p: PresetId) => (isConfigured(p) ? configFor(p).apiKey.trim() : "");

/** The keys the CLI would get, by variable. */
function keysFor(id: CliId): Record<string, string> {
  return Object.fromEntries(Object.entries(CLIS[id].keys).map(([p, v]) => [v, keyOf(p as PresetId)]).filter(([, k]) => k));
}

/** Whether it has a key to work with: its provider's, or any it knows for one that takes any. */
export const providerReady = (id: CliId) => Object.keys(keysFor(id)).length > 0;

/** "your Anthropic key", "your OpenAI and Google keys" */
export function keysLabel(id: CliId) {
  const names = Object.entries(CLIS[id].keys).filter(([p]) => keyOf(p as PresetId)).map(([p]) => presetOf(p as PresetId).label);
  if (!names.length) return "no key yet";
  return `your ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)} keys` : `${names[0]} key`}`;
}

/** Who to connect, for a CLI that has no key yet. */
export const connectName = (id: CliId) => { const p = CLIS[id].provider; return p ? PROVIDER_NAME[p] : "a provider"; };

export async function startCli(id: CliId, model: string, size: { cols: number; rows: number }) {
  const c = CLIS[id];
  const keys = keysFor(id);
  if (!Object.keys(keys).length) throw new Error(`Add a key for ${connectName(id)} in Settings to use ${c.name}.`);
  holdSnapshots();
  return spawnProgram(cliBin(c), c.args(model), { ...size, cwd: APP_DIR, env: { ...c.env, ...keys } });
}
