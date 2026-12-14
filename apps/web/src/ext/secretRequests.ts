// An extension asking the person for a key (MCP elicitation, offered only with the
// secrets:request permission; ./host.ts). Each request waits here until the chat's card
// (SecretRequestCard) answers it. A saved value is kept as one of the project's secrets
// (src/secrets.ts, this browser's IndexedDB) and handed to the extension that asked. It goes
// to that extension only: never into the conversation, so the model never sees it.
import { useSyncExternalStore } from "react";
import type { SecretPrompt } from "./host";

type SecretField = { key: string; name: string; title: string; description?: string };
type SecretRequest = { id: number; ext: string; message: string; fields: SecretField[] };
type Answer = Awaited<ReturnType<SecretPrompt>>;

const waiting = new Map<number, (a: Answer) => void>();
let queue: SecretRequest[] = [];
let next = 1;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };

/** A field's key as an environment variable name: api_key → API_KEY. */
export const envName = (key: string) => key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").toUpperCase().replace(/^(?=\d)/, "KEY_").slice(0, 64) || "API_KEY";

/** The string fields of an elicitation schema; anything else isn't a key and isn't asked for. */
function fieldsOf(schema: unknown): SecretField[] {
  const props = (schema as { properties?: Record<string, { type?: string; title?: string; description?: string }> } | undefined)?.properties ?? {};
  return Object.entries(props)
    .filter(([, p]) => p?.type === "string")
    .slice(0, 4)
    .map(([key, p]) => ({ key, name: envName(key), title: (p.title ?? key).slice(0, 60), description: p.description?.slice(0, 160) }));
}

/** What host.ts calls: shows a card and waits for Save or Not now. */
const promptForSecret: SecretPrompt = (ext, request) => new Promise((resolve) => {
  const fields = fieldsOf(request.requestedSchema);
  if (!fields.length) { resolve({ action: "decline" }); return; }
  const id = next++;
  waiting.set(id, resolve);
  queue = [...queue, { id, ext, message: String(request.message ?? "").slice(0, 300), fields }];
  emit();
});

function settle(id: number, answer: Answer) {
  waiting.get(id)?.(answer);
  waiting.delete(id);
  queue = queue.filter((r) => r.id !== id);
  emit();
}

/** Saves the values as the project's secrets, then gives them to the extension. */
export async function saveSecretRequest(id: number, values: Record<string, string>) {
  const req = queue.find((r) => r.id === id);
  if (!req) return;
  const { setSecret } = await import("@/secrets");
  const given = req.fields.flatMap((f) => (values[f.key] ? [[f, values[f.key]!] as const] : []));
  for (const [f, v] of given) await setSecret(f.name, v);
  settle(id, { action: "accept", content: Object.fromEntries(given.map(([f, v]) => [f.key, v])) });
}

export const declineSecretRequest = (id: number) => settle(id, { action: "decline" });

/** The oldest request still waiting, for the card. */
export const useSecretRequest = () => useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => queue[0] ?? null);

let wired = false;
/** Hands promptForSecret to the extension host, once (host.ts loads only when it's used). */
export function wireSecretPrompt() {
  if (wired) return;
  wired = true;
  void import("./host").then((m) => m.setSecretPrompt(promptForSecret)).catch(() => { wired = false; });
}
