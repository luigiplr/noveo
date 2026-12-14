// The agent's side for e2e specs, with no tokens spent: v0id-browser's tools called as the agent
// would, the chat's items, and a chat turn the scripted model runs (e2e/mockModel.ts).
import type { Page } from "@playwright/test";
import { expect } from "./fixtures";

type Content = { type: string; text?: string; data?: string };
type Result = { isError?: boolean; content: Content[] };
export type Item = { kind: string; text?: string; name?: string; state?: string; detail?: string; tone?: string; checkpoint?: string };

/** A v0id-browser tool, called as the agent would; its text. */
export async function tool(app: Page, name: string, args: Record<string, unknown> = {}): Promise<{ text: string; isError: boolean; image: boolean }> {
  const r = await app.evaluate(([n, a]) => (window.factory as unknown as { mcp: { call(n: string, a: object): Promise<Result> } }).mcp.call(n, a), [name, args] as const);
  return { text: r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n"), isError: !!r.isError, image: r.content.some((c) => c.type === "image") };
}

export const chat = (app: Page) => app.evaluate(() => (window.factory.state as unknown as { chat: Item[] }).chat);

/**
 * A chat turn the scripted model runs: the calls in order, then its reply ("e2e done: <the last
 * result>"). Resolves with the reply and the turn's tool steps. `during` runs while it waits
 * (to answer a question card).
 */
export async function scripted(app: Page, calls: [string, object][], during?: () => Promise<void>, timeout = 120_000) {
  const from = (await chat(app)).length;
  const text = `Run the e2e script.\n${calls.map(([n, a]) => `[e2e] call ${n} ${JSON.stringify(a)}`).join("\n")}`;
  // Not awaited in the page: a turn that asks the user waits for the card.
  await app.evaluate((t) => { void window.factory.send(t); }, text);
  if (during) await during();
  await expect.poll(async () => (await chat(app)).slice(from).find((i) => i.kind === "agent" && i.text?.startsWith("e2e done"))?.text ?? "", { timeout }).toContain("e2e done");
  await app.waitForFunction(() => !window.factory.state.busy, null, { timeout: 30_000 });
  const items = (await chat(app)).slice(from);
  return { reply: items.findLast((i) => i.kind === "agent")?.text ?? "", steps: items.filter((i) => i.kind === "tool") };
}
