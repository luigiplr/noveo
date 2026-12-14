// add_integration: a service wired into the app in one step, as v0 and Lovable offer. The tool
// asks the person for the keys it needs (ask_user's secret fields: stored in this browser and
// .env.local, never shown to the model), installs pinned packages with bun, and hands the agent
// short setup notes for the code it then writes. A short catalog on purpose: services that work
// from a Next.js app with an API key and nothing else to sign up for in Noveo.
import { devKind, exec } from "@/linux";
import { secretNames } from "@/secrets";
import type { AskQuestion } from "@/agent";
import { CATALOG, installCommand } from "./integrationCatalog";
import type { HostTool } from "./types";

export function addIntegrationTool(ask: ((q: AskQuestion[], signal?: AbortSignal) => Promise<string[]>) | undefined): HostTool {
  return {
    name: "add_integration",
    description: `Adds a service to the app in one step: asks the user for its keys (stored as secrets), installs its packages, and returns setup notes for the code to write. One of: ${Object.entries(CATALOG).map(([id, i]) => `${id} (${i.label})`).join(", ")}. For anything else, bun add and ask_user with a secret field.`,
    idempotent: false,
    inputSchema: { type: "object", properties: { name: { type: "string", enum: Object.keys(CATALOG) } }, required: ["name"] },
    async execute(input, { signal }) {
      const id = String((input as { name?: unknown }).name ?? "");
      const it = CATALOG[id];
      if (!it) throw new Error(`no integration "${id}"; one of ${Object.keys(CATALOG).join(", ")}`);
      if (devKind() === "wordpress") throw new Error("this is a WordPress site: use a WordPress plugin for that instead");
      const lines: string[] = [];

      const have = new Set(await secretNames());
      const missing = it.keys.filter((k) => !have.has(k.name));
      if (missing.length) {
        if (!ask) lines.push(`Keys not set yet: ${missing.map((k) => k.name).join(", ")}. Ask the user with ask_user and a secret field for each.`);
        else {
          await ask(missing.map((k) => ({ question: k.question, secret: k.name })), signal);
          const now = new Set(await secretNames());
          const still = missing.filter((k) => !now.has(k.name)).map((k) => k.name);
          lines.push(still.length ? `The user skipped ${still.join(", ")}: the code must handle it missing, or ask again later.` : `Keys set: ${missing.map((k) => k.name).join(", ")}.`);
        }
      } else lines.push(`Keys already set: ${it.keys.map((k) => k.name).join(", ")}.`);

      const r = await exec(installCommand(it.packages), 180_000, signal);
      lines.push(r.code === 0 ? `Installed ${it.packages.join(", ")}.` : `Installing failed (exit ${r.code ?? "timeout"}):\n${r.output.trim()}\nRetry with run: bun add ${it.packages.join(" ")}`);
      lines.push(`Code reads them as process.env.NAME (.env.local, which next dev reloads). Never write a key into a file.\n\n${it.label} setup:\n${it.notes}`);
      return lines.join("\n");
    },
  };
}
