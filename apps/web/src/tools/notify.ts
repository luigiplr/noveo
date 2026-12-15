// notify_user: a notification for the person (a system one when they're in another tab), for a
// question only they can answer or a long task that finished.
import { agentPing } from "@/ui/notify";
import type { HostTool } from "./types";

export const notifyUserTool: HostTool = {
  name: "notify_user",
  description:
    "Sends the user a notification (a system notification if they are in another tab). Only for two cases: you are blocked on a question only they can answer, or a long task (several minutes) is finished. Never for progress, small steps, or a turn that ends normally: they are told when a turn ends. At most once per turn. Keep message to one short sentence.",
  idempotent: false,
  inputSchema: {
    type: "object",
    properties: {
      message: { type: "string", description: "One short sentence: the question, or what is done." },
      kind: { type: "string", enum: ["question", "done"] },
    },
    required: ["message", "kind"],
  },
  async execute(input) {
    const { message, kind } = input as { message: string; kind: "question" | "done" };
    const how = await agentPing(String(message).slice(0, 200), kind === "question" ? "question" : "done");
    return how === "skipped" ? "Not sent (sent one moments ago)." : "Sent.";
  },
};
