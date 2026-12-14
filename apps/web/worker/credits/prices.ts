// The models Noveo credits pay for, and what each token costs, in micro-dollars per token
// (the same number as dollars per million tokens). Anthropic's list prices, checked 2026-12-13
// in the Claude API reference; cache writes are 1.25 times the input price. Credits are
// charged at these prices, no markup: Pro's subscription is what pays for Noveo.

export type Price = { input: number; output: number; cacheRead: number; cacheWrite: number };

/** The id the agent asks for → AI Gateway's model id and its price. */
export const MODELS: Record<string, { gateway: string; label: string; price: (promptTokens: number) => Price }> = {
  "claude-opus-5-5": { gateway: "anthropic/claude-opus-5-5", label: "Claude Opus 5.5", price: () => ({ input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 }) },
  "claude-sonnet-5-5": { gateway: "anthropic/claude-sonnet-5-5", label: "Claude Sonnet 5.5", price: () => ({ input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 }) },
  // Haiku 5.5 costs more past 100K prompt tokens.
  "claude-haiku-5-5": {
    gateway: "anthropic/claude-haiku-5-5",
    label: "Claude Haiku 5.5",
    price: (prompt) => (prompt > 100_000 ? { input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 } : { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 }),
  },
};

export type Usage = { prompt: number; completion: number; cacheRead: number; cacheWrite: number };

/** What a request cost, in whole micro-dollars (rounded up). */
export function costOf(model: string, u: Usage): number {
  const m = MODELS[model];
  if (!m) return 0;
  const p = m.price(u.prompt);
  const uncached = Math.max(0, u.prompt - u.cacheRead - u.cacheWrite);
  return Math.ceil(uncached * p.input + u.cacheRead * p.cacheRead + u.cacheWrite * p.cacheWrite + u.completion * p.output);
}

/** The most a request can cost: its prompt (about 3.5 characters a token) and all of max_tokens. */
export function ceilingOf(model: string, bodyChars: number, maxTokens: number): number {
  const prompt = Math.ceil(bodyChars / 3.5);
  return costOf(model, { prompt, completion: maxTokens, cacheRead: 0, cacheWrite: 0 });
}
