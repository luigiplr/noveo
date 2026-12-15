// The visitor's Figma personal access token, in this browser's IndexedDB only (src/ui/kv.ts).
// It is never logged, never written to the guest disk, and sent only to api.figma.com, which
// allows browser requests: the tab calls Figma directly (src/figma/api.ts).
import { kv } from "@/ui/kv";

export type FigmaAccount = { token: string; handle?: string; email?: string };

const KEY = "figma.account";
const listeners = new Set<() => void>();

export const loadFigma = () => kv.get<FigmaAccount>(KEY).catch(() => undefined);
export const onFigmaChange = (l: () => void) => (listeners.add(l), () => { listeners.delete(l); });
const changed = () => { for (const l of listeners) l(); };

/** Checks the token with Figma (GET /v1/me), then keeps it. Throws Figma's reason when it's refused. */
export async function connectFigma(token: string, signal?: AbortSignal): Promise<FigmaAccount> {
  const t = token.trim();
  if (!t) throw new Error("Paste a token first.");
  const { figmaGet, FigmaError } = await import("./api");
  let account: FigmaAccount = { token: t };
  try {
    const me = await figmaGet<{ handle?: string; email?: string }>(t, "/v1/me", signal);
    account = { token: t, ...(me.handle ? { handle: me.handle } : {}), ...(me.email ? { email: me.email } : {}) };
  } catch (e) {
    // A token made without the "current user" scope can still read files.
    if (!(e instanceof FigmaError)) throw e;
    if (e.status === 401 || /didn't accept/.test(e.message)) throw new Error("Figma didn't accept this token.", { cause: e });
    if (!(e.status === 403 && /scope/i.test(e.message))) throw e;
  }
  await kv.set(KEY, account);
  changed();
  return account;
}

export async function forgetFigma() {
  await kv.del(KEY);
  changed();
}
