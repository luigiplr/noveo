// "Fix it" on the preview's error states: one message to the agent with the error, the end of
// next dev's log and the route. Pure, so it is tested on its own (scripts/fixPrompt.test.mjs).
import type { PromptFile } from "./factory";

/** The last `n` lines, without trailing blank ones. */
export function tailLines(text: string, n: number): string {
  const lines = text.replace(/\s+$/, "").split("\n");
  return lines.slice(Math.max(0, lines.length - n)).join("\n");
}

export function fixMessage(o: { error: string; log?: string | null; route: string }): { text: string; files: PromptFile[] } {
  const log = o.log ? tailLines(o.log, 40) : "";
  const body = [
    `Route: ${o.route || "/"}`,
    `Error:\n${o.error.trim().slice(0, 4000)}`,
    log ? `Last lines of /tmp/next.log:\n${log}` : "",
  ].filter(Boolean).join("\n\n");
  return { text: "Fix the error in the preview.", files: [{ name: "Preview error", text: body }] };
}
