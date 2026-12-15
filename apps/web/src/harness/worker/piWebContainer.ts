// Experimental Pi SDK host: a browser Node.js runtime, not unkernel and not Pi's CLI bundle.
import { WebContainer } from "@webcontainer/api";

const CHECK = `import { createAgentSession, ModelRuntime, SessionManager } from "@earendil-works/pi-coding-agent";
const modelRuntime = await ModelRuntime.create();
const available = await modelRuntime.getAvailable();
const model = process.env.NOVEO_PROVIDER ? modelRuntime.getModel(process.env.NOVEO_PROVIDER, process.env.NOVEO_MODEL) : available[0];
const { session } = await createAgentSession({ sessionManager: SessionManager.inMemory(), model, modelRuntime });
session.subscribe((event) => console.log(JSON.stringify(event)));
if (process.env.NOVEO_TEST_PROMPT) await session.prompt(process.env.NOVEO_TEST_PROMPT);
console.log(JSON.stringify({ type: "pi-session", tools: session.getActiveToolNames(), model: session.model?.id ?? null, text: session.getLastAssistantText() }));
session.dispose();
`;

export type PiWebContainerResult = { tools: string[]; model: string | null; text: string; node: string };
export type PiWebContainerOptions = { env?: Record<string, string>; providers?: Record<string, { baseUrl: string }>; prompt?: string };

/** Boot a real Pi SDK in WebContainer and return its active tools, with progress for a local bench. */
export async function runPiWebContainerCheck(progress: (line: string) => void = () => {}, options: PiWebContainerOptions = {}): Promise<PiWebContainerResult> {
  progress("Booting WebContainer");
  const container = await WebContainer.boot({ coep: "require-corp", workdirName: "pi-sdk-check" });
  try {
    const config = options.providers ? {
      ".pi": { directory: { agent: { directory: {
        "models.json": { file: { contents: JSON.stringify({ providers: options.providers }, null, 2) } },
      } } } },
    } : {};
    await container.mount({
      "package.json": { file: { contents: JSON.stringify({ private: true, type: "module", dependencies: { "@earendil-works/pi-coding-agent": "1.7.0" } }, null, 2) } },
      "check.mjs": { file: { contents: CHECK } },
      ...config,
    });
    const run = async (command: string, args: string[], env?: Record<string, string>) => {
      progress(`${command} ${args.join(" ")}`);
      const process = await container.spawn(command, args, env ? { env } : undefined);
      let output = "";
      await process.output.pipeTo(new WritableStream({ write(chunk) { output += chunk; progress(chunk); } }));
      const code = await process.exit;
      if (code !== 0) throw new Error(`${command} exited with code ${code}: ${output.slice(-2000)}`);
      return output;
    };
    const node = (await run("node", ["--version"])).trim();
    await run("npm", ["install", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"]);
    const output = await run("node", ["check.mjs"], { ...options.env, ...(options.prompt ? { NOVEO_TEST_PROMPT: options.prompt } : {}), PI_OFFLINE: "1", PI_SKIP_VERSION_CHECK: "1" });
    const line = output.trim().split("\n").findLast((entry) => entry.startsWith('{"type":"pi-session"'));
    if (!line) throw new Error(`Pi did not create a session: ${output.slice(-2000)}`);
    const result = JSON.parse(line) as { tools: string[]; model: string | null; text: string };
    return { ...result, node };
  } finally {
    container.teardown();
  }
}
