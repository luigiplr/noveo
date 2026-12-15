// add_integration: a service wired into the app in one step, as v0 and Lovable offer. The tool
// asks the person for the keys it needs and writes them to .env.local, installs pinned packages
// with bun, and hands the agent
// short setup notes for the code it then writes. A short catalog on purpose: services that work
// from a Next.js app with an API key and nothing else to sign up for in Noveo.
import { devKind, exec } from "@/linux";
import { readEnv, setEnv } from "@/envFile";
import type { AskQuestion } from "@/agent";
import { CATALOG, installCommand } from "./integrationCatalog";
import type { HostTool } from "./types";

export function addIntegrationTool(ask: ((q: AskQuestion[], signal?: AbortSignal) => Promise<string[]>) | undefined): HostTool {
  return {
    name: "add_integration",
    description: `Adds a service to the app in one step: asks the user for its keys (written to .env.local), installs its packages, and returns setup notes for the code to write. One of: ${Object.entries(CATALOG).map(([id, i]) => `${id} (${i.label})`).join(", ")}. For anything else, bun add, ask_user for keys, and write them to .env.local.`,
    idempotent: false,
    inputSchema: { type: "object", properties: { name: { type: "string", enum: Object.keys(CATALOG) } }, required: ["name"] },
    async execute(input, { signal }) {
      const id = String((input as { name?: unknown }).name ?? "");
      const it = CATALOG[id];
      if (!it) throw new Error(`no integration "${id}"; one of ${Object.keys(CATALOG).join(", ")}`);
      if (devKind() === "wordpress") throw new Error("this is a WordPress site: use a WordPress plugin for that instead");
      const lines: string[] = [];

      const have = await readEnv();
      const missing = it.keys.filter((k) => !have[k.name]);
      if (missing.length) {
        if (!ask) lines.push(`Keys not set yet: ${missing.map((k) => k.name).join(", ")}. Ask the user with ask_user and write them to .env.local.`);
        else {
          const answers = await ask(missing.map((k) => ({ question: k.question })), signal);
          // A key has no spaces: "decide for me" or a sentence isn't one.
          const given = missing.flatMap((k, i) => { const a = answers[i]?.trim() ?? ""; return a && !/\s/.test(a) ? [[k.name, a] as const] : []; });
          await setEnv(Object.fromEntries(given));
          const still = missing.filter((k) => !given.some(([n]) => n === k.name)).map((k) => k.name);
          lines.push(still.length ? `The user didn't give ${still.join(", ")}: the code must handle it missing, or ask again later.` : `Keys set in .env.local: ${missing.map((k) => k.name).join(", ")}.`);
        }
      } else lines.push(`Keys already set: ${it.keys.map((k) => k.name).join(", ")}.`);

      const r = await exec(installCommand(it.packages), 180_000, signal);
      lines.push(r.code === 0 ? `Installed ${it.packages.join(", ")}.` : `Installing failed (exit ${r.code ?? "timeout"}):\n${r.output.trim()}\nRetry with run: bun add ${it.packages.join(" ")}`);
      lines.push(`Code reads them as process.env.NAME (.env.local, which next dev reloads). Keep keys out of other files and out of NEXT_PUBLIC_ variables.\n\n${it.label} setup:\n${it.notes}`);
      return lines.join("\n");
    },
  };
}
