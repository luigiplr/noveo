// A model provider's error response, in its own words, for the line a failed turn shows
// (src/modelRetry.ts). Plain TypeScript, so node --test can load it.

/**
 * A failed response's error message: JSON `error.message` (Anthropic, OpenAI and most
 * others), else the start of its text, in one line of at most 200 characters. It consumes
 * the body; only for responses that are thrown away.
 */
export async function detailOf(res: Response): Promise<string | undefined> {
  try {
    const text = (await res.text()).slice(0, 4000);
    let msg: unknown = text;
    try {
      const j = JSON.parse(text);
      msg = j?.error?.message ?? j?.message ?? (typeof j?.error === "string" ? j.error : text);
    } catch { /* not JSON: the text itself */ }
    const one = String(msg).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    return one ? (one.length > 200 ? one.slice(0, 199) + "…" : one) : undefined;
  } catch {
    return undefined;
  }
}
