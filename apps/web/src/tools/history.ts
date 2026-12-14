// The agent's history tools (src/gitHistory.ts): what changed, and going back. Each turn is a
// commit (factory.ts commits after the turn), so "turns back" counts commits.
import type { HostTool } from "./types";
import { commits, diffSince, restoreTo } from "@/ui/history";

export function historyTools(changed: (path: string) => void): HostTool[] {
  return [
    {
      name: "diff_since",
      description: "Shows what changed in the app's files since a commit, or since N turns ago (each of your turns is a commit; turns: 1 is this turn so far, 2 includes the turn before). Uncommitted work is included. Returns a stat and the patch; pass path for one file or folder. Without arguments it also lists recent commits.",
      idempotent: true,
      inputSchema: {
        type: "object",
        properties: {
          ref: { type: "string", description: "A commit (sha or HEAD~2). Overrides turns." },
          turns: { type: "integer", minimum: 1, maximum: 50 },
          path: { type: "string", description: "Limit to this file or folder." },
        },
      },
      async execute(input: { ref?: string; turns?: number; path?: string }) {
        const diff = await diffSince(input);
        if (input.ref || input.turns || input.path) return diff;
        const recent = (await commits(10)).map((c) => `${c.short} ${c.subject}`).join("\n");
        return `Recent commits (newest first):\n${recent}\n\n${diff}`;
      },
    },
    {
      name: "restore",
      description: "Puts every app file back as it was at a commit (files added since are removed). Use it to undo work that went wrong, or when the user asks to go back. It never loses history: the current state is committed first, and the restore is a new commit, so restoring again undoes it. Get commits from diff_since.",
      idempotent: false,
      inputSchema: { type: "object", properties: { ref: { type: "string", description: "The commit to go back to (sha or HEAD~N)." } }, required: ["ref"] },
      async execute({ ref }: { ref: string }) {
        const r = await restoreTo(String(ref ?? ""));
        for (const p of r.changed) changed(p);
        if (!r.changed.length) return `Already at ${ref}; nothing changed.`;
        return `Restored ${r.changed.length} file${r.changed.length === 1 ? "" : "s"} to ${ref} (${r.commit?.short ?? "no new commit"}):\n${r.changed.slice(0, 60).join("\n")}`;
      },
    },
    {
      name: "directions",
      description: "Directions are the user's side-by-side ways of building the app (git branches; your commits go to the current one). Without action, lists them. Start or switch only when the user asks; the user says \"direction\", never \"branch\".",
      idempotent: false,
      inputSchema: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["list", "start", "switch"] },
          name: { type: "string", description: "start: its name. switch: the direction to go to." },
          from: { type: "string", description: "start: the commit to start from (default HEAD)." },
        },
      },
      async execute(input: { action?: string; name?: string; from?: string }) {
        const d = await import("@/ui/directions");
        const listed = async () => (await d.loadDirections()).map((x) => `${x.current ? "* " : "  "}${x.label}${x.main ? " (main line)" : ""}: ${x.tip.short} ${x.tip.subject}`).join("\n");
        if (input.action === "start" || input.action === "switch") {
          const r = input.action === "start"
            ? await d.tryFrom(String(input.from || "HEAD"), input.name, "agent")
            : await d.switchTo(String(input.name ?? ""), "agent");
          for (const p of r.changed) changed(p);
          return `On "${r.direction.label}" now; ${r.changed.length} file${r.changed.length === 1 ? "" : "s"} changed. Read files again before editing.\n${await listed()}`;
        }
        return (await listed()) || "No history in this project.";
      },
    },
  ];
}
