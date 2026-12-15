// check_everything: the /check dialog's run (src/checks), for the agent.
import type { HostTool } from "./types";

export const checkEverythingTool: HostTool = {
  name: "check_everything",
  description: "Runs diagnostics, security_check and audit_page side by side and returns one report grouped by kind (code, security, accessibility), worst first, each item with where it is and what to fix. Use it before you call a larger change done; for a quick check after an edit, diagnostics alone is faster.",
  idempotent: true,
  inputSchema: { type: "object", properties: {} },
  async execute() {
    const [{ getState }, { checkEverything }, { mergeChecks, formatChecks }] = await Promise.all([import("@/ui/factory"), import("@/checks/store"), import("@/checks/report")]);
    return formatChecks(mergeChecks(await checkEverything(getState().projectId ?? "default")));
  },
};
