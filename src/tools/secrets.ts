// list_secrets: the names of the app's secrets (src/secrets.ts), never their values.
import type { HostTool } from "./types";
import { secretNames } from "@/secrets";

export const listSecretsTool: HostTool = {
  name: "list_secrets",
  description: "Lists the names of the secrets this project has (API keys and the like the user gave through ask_user's secret field). Values are never shown. Server code reads them as process.env.NAME (they are in .env.local, which next dev loads); never put a value in a file or NEXT_PUBLIC_ variable.",
  idempotent: true,
  inputSchema: { type: "object", properties: {} },
  async execute() {
    const names = await secretNames();
    return names.length ? `Secrets set for this project: ${names.join(", ")}.` : "No secrets yet. Ask for one with ask_user and a secret field.";
  },
};
