// Visual edit's agent tool: the element the user picked in the preview (src/ui/selection.ts).
import type { HostTool } from "./types";
import { describePick, lastPick } from "@/ui/selection";

export const getSelectionTool: HostTool = {
  name: "get_selection",
  description: "Returns the element the user last picked in the preview with the select tool: its source file:line (when known), component, route, tag, text and HTML. Their message already includes it when they sent one with it; use this to read it again or to check for a newer pick.",
  idempotent: true,
  inputSchema: { type: "object", properties: {} },
  async execute() {
    const p = lastPick();
    return p ? describePick(p) : "Nothing is selected. The user picks an element with the select button above the preview.";
  },
};
