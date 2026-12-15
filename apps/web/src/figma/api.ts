// Figma's REST API from the tab. api.figma.com answers browser requests (Access-Control-Allow-
// Origin: *, X-Figma-Token allowed; checked 2026-12-15), so netFetch's first, direct try is the
// one that runs: the token goes from this browser to Figma and nowhere else.
import { blockedLine, BlockedByBrowser, netFetch } from "@/net";

const API = "https://api.figma.com";

export class FigmaError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = "FigmaError";
  }
}

function reason(status: number, err: string, retryAfter: string | null): string {
  if (status === 401 || (status === 403 && /invalid token|expired/i.test(err))) return "Figma didn't accept the token. Connect Figma again in Settings.";
  if (status === 403 && /scope/i.test(err)) return `The Figma token is missing a permission: ${err}`;
  if (status === 403) return "This Figma account can't open that file. Check you can open it in Figma, or ask its owner to share it.";
  if (status === 404) return "Figma has no file or node at that link.";
  if (status === 429) return `Figma is limiting requests for now${retryAfter ? `; try again in ${retryAfter} s` : ""}.`;
  return `Figma answered HTTP ${status}${err ? `: ${err}` : ""}.`;
}

/** GET a Figma API path as JSON with the visitor's token. */
export async function figmaGet<T>(token: string, path: string, signal?: AbortSignal): Promise<T> {
  let r: Response;
  try {
    r = await netFetch(`${API}${path}`, { headers: { "X-Figma-Token": token }, credentials: "omit", signal });
  } catch (e) {
    if (e instanceof BlockedByBrowser) throw new Error(blockedLine(API, e), { cause: e });
    throw e;
  }
  const body = (await r.json().catch(() => null)) as (T & { err?: string; message?: string }) | null;
  if (!r.ok) throw new FigmaError(r.status, reason(r.status, String(body?.err ?? body?.message ?? ""), r.headers.get("retry-after")));
  if (!body) throw new FigmaError(r.status, "Figma sent an empty answer.");
  return body;
}
