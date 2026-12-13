// "Project instructions": what the person wants every agent to know about one project (brand,
// tone, rules, things to remember). Kept in IndexedDB per project id, where the editor and the
// chat agent read them at once, Linux booted or not. They are also written into the project's
// AGENTS.md between markers (src/projectGuide.ts), so fx in the terminal sees them and they
// travel with the project's files. A project that arrives with that section and nothing saved
// here (an import, another browser) takes its text from the file.
import { kv } from "@/ui/kv";
import { readFile, writeFile } from "@/linux";
import { instructionsIn, withInstructions } from "./projectGuide";

const key = (id: string) => `project.instructions.${id}`;
const GUIDE = "AGENTS.md";

let current = { id: "", text: "" };
const listeners = new Set<() => void>();
export function onInstructionsChange(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; }

/** The open project's instructions, as last loaded or saved (the chat agent's prompt reads this). */
export const currentInstructions = () => current.text;

export async function loadInstructions(id: string): Promise<string> {
  const text = (await kv.get<string>(key(id)).catch(() => null)) ?? "";
  current = { id, text };
  return text;
}

export async function saveInstructions(id: string, text: string): Promise<void> {
  const next = text.trim();
  await kv.set(key(id), next);
  if (current.id === id || !current.id) current = { id, text: next };
  listeners.forEach((f) => f());
  await writeGuide(next).catch((e) => console.warn("[instructions] could not write AGENTS.md", e));
}

/** Puts the text in the open project's AGENTS.md (only when it differs, so the project doesn't read as changed). */
async function writeGuide(text: string) {
  const md = await readFile(GUIDE);
  if (md === null && !text) return;
  const next = withInstructions(md ?? "", text);
  if (next !== md) await writeFile(GUIDE, next);
}

/**
 * After a project opens (Linux up): the file and the saved text agree. Saved text wins; with
 * none saved, a section already in the file is adopted.
 */
export async function syncInstructions(id: string): Promise<void> {
  const saved = await loadInstructions(id);
  if (saved) return writeGuide(saved);
  const inFile = instructionsIn((await readFile(GUIDE)) ?? "");
  if (inFile) {
    await kv.set(key(id), inFile);
    current = { id, text: inFile };
    listeners.forEach((f) => f());
  }
}
