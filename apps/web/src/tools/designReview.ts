// design_review: a vision sub-agent looks at the preview at 400 px and 1440 px, light and dark
// (src/ui/views.ts), against the design guide and the app's DESIGN.md, and reports what to fix.
// It runs in the visitor's tab on their own model, like every sub-agent (spawn_agent). A CLI
// harness has a vision model of its own: with no reviewer, the screenshots come back to it as
// images with the brief (src/mcp/noveoServer.ts).
import type { HostTool } from "./types";
import type { TurnPrompt } from "@/agent";
import { readFile } from "@/linux";
import { readSkillFile } from "@/skills";

const REVIEWER = `You are a senior product designer reviewing a web app from screenshots. You get the app's design guide and its DESIGN.md, then screenshots of one page at 400 px (a phone) and 1440 px (a desktop), each in light and dark mode.
Report what a careful designer would fix, most important first, as a short numbered list. Each item: what is wrong, where (which width or mode, which part of the page), and the fix in concrete CSS/Tailwind terms. Look for: broken or cramped layout at 400 px, overflow, unreadable contrast (especially in dark mode), inconsistent spacing and type scale, weak hierarchy, misaligned edges, missing states, placeholder or AI-sounding copy, and anything that breaks the guide. Skip praise. If it is good, say so in one line and list only real problems. At most 10 items.`;

export type Capture = () => Promise<{ label: string; data: string; mimeType: string; note?: string }[]>;
export type AskVision = (instructions: string, prompt: TurnPrompt, signal?: AbortSignal) => Promise<string>;

/** A result with images, for a caller whose own model looks at them (an MCP tool result). */
type ImageResult = { text: string; images: { data: string; mimeType: string }[] };

/** `ask`: the reviewer's model call; null hands the screenshots and the brief back to the caller's model. */
export function designReviewTool(capture: Capture, ask: AskVision | null): HostTool {
  return {
    name: "design_review",
    description: ask
      ? "Screenshots the current page at 400 px and 1440 px wide, in light and dark mode, and has a reviewer with vision critique them against the design guide and DESIGN.md. Returns a short list of fixes, most important first. Call it after a big visual change (a new page, a redesign), then fix what matters. It takes a model call of its own."
      : "Screenshots the current page at 400 px and 1440 px wide, in light and dark mode, and returns them with the design guide, the app's DESIGN.md and a reviewer's brief. Review them as the brief says, then fix what matters. Call it after a big visual change (a new page, a redesign).",
    idempotent: true,
    inputSchema: { type: "object", properties: { focus: { type: "string", description: "Optional: what to look at closely (\"the pricing table\", \"mobile nav\")." } } },
    async execute({ focus }: { focus?: string }, { signal }) {
      const views = await capture();
      if (!views.length) return "Couldn't take the screenshots (the preview has no page).";
      const [guide, design] = await Promise.all([
        readSkillFile("~/.factory/skills/design/SKILL.md").catch(() => ""),
        readFile("DESIGN.md").catch(() => null),
      ]);
      const text = [
        guide && `Design guide:\n${guide.slice(0, 12_000)}`,
        design && `The app's DESIGN.md:\n${design.slice(0, 8_000)}`,
        focus && `Look closely at: ${focus}`,
        "Screenshots follow, each after its label.",
      ].filter(Boolean).join("\n\n");
      const prompt: TurnPrompt = [
        { type: "text", text },
        ...views.flatMap((v) => [{ type: "text" as const, text: `${v.label}${v.note ? ` (${v.note})` : ""}:` }, { type: "image" as const, data: v.data, mimeType: v.mimeType }]),
      ];
      if (!ask) return { text: `${REVIEWER}\n\n${text}\n\n${views.map((v) => `${v.label}${v.note ? ` (${v.note})` : ""}`).join("; ")}, in that order.`, images: views.map((v) => ({ data: v.data, mimeType: v.mimeType })) } satisfies ImageResult;
      const report = await ask(REVIEWER, prompt, signal);
      return report.trim() || "The reviewer had nothing to say.";
    },
  };
}
