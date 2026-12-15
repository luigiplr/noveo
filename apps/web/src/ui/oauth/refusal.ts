// Why a provider's safety filter stopped a reply. Anthropic sends `stop_details` (a category such
// as "cyber" and an explanation) with stop_reason "refusal", but the OpenAI chunk format libfx
// reads has only finish_reason "content_filter", and libfx reports that as a bare
// `ContentFiltered`. The translator notes the details here and the chat's error line takes them.

type Refusal = { category: string | null; explanation: string | null; at: number };

let last: Refusal | null = null;

/** Notes a refusal's `stop_details`, if the provider sent any. */
export function noteRefusal(details: unknown) {
  const d = (details && typeof details === "object" ? details : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  last = { category: str(d.category), explanation: str(d.explanation), at: Date.now() };
}

/** The last refusal from the past few minutes, once: the error line that reads it clears it. */
export function takeRefusal(): Omit<Refusal, "at"> | null {
  const r = last;
  last = null;
  if (!r || Date.now() - r.at > 5 * 60_000) return null;
  return { category: r.category, explanation: r.explanation };
}
