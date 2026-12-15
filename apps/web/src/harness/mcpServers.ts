// The MCP servers a CLI harness starts with: every one noveo-mcp reaches (src/mcp/guestBridge.ts),
// that is Noveo's own tools (the `noveo` server, the same tools fx's Chat has), the person's
// connections and their plugins' extensions, each a stdio server in the CLI's own config. Claude
// Code takes --mcp-config, Codex `-c mcp_servers.*`, OpenCode its config's `mcp`. pi has no MCP
// client: it reaches the same servers with `noveo-mcp call` in its shell, as the machine's guide
// says (src/ui/fxEnvironment.ts), as fx's terminal does.
import type { CliId } from "./catalog";

type Launch = { args: string[]; env: Record<string, string> };

// Noveo's tools can wait on the person (publish asks first) or run for minutes (find_unused).
const TOOL_TIMEOUT_SEC = 600;

/** The launch with the servers added; unchanged when the bridge is unavailable. */
export async function withMcpServers(id: CliId, launch: Launch): Promise<Launch> {
  if (id === "pi") return launch;
  let names: string[];
  let command: string;
  try {
    const kind = (await import("@/linux")).devKind();
    const m = await import("@/mcp/guestBridge");
    // Independent services come up together: the kind's docs, the plugin list and the guest bridge.
    const [servers] = await Promise.all([
      m.bridgeServers(),
      m.addGuestMcp(),
      import("@/mcp/kindConnections").then((m) => m.connectKindDefaults(kind)).catch(() => {}),
    ]);
    names = servers.map((s) => s.name);
    command = m.GUEST_MCP_PATH;
  } catch (e) {
    console.warn("[harness] Noveo's MCP servers aren't available to the CLI:", (e as Error).message);
    return launch;
  }
  return addMcpServers(id, launch, names, command);
}

/** Each CLI's config for the servers, all run as `<command> <name>`. Pure, for scripts/harness-mcp.test.mjs. */
export function addMcpServers(id: CliId, launch: Launch, names: string[], command: string): Launch {
  if (!names.length) return launch;
  switch (id) {
    case "claude": {
      const mcpServers = Object.fromEntries(names.map((n) => [n, { type: "stdio", command, args: [n] }]));
      // Before the CLI's other flags: --mcp-config takes values until the next flag.
      return { ...launch, args: ["--mcp-config", JSON.stringify({ mcpServers }), ...launch.args] };
    }
    case "codex":
      return {
        ...launch,
        args: [
          ...names.flatMap((n) => [
            "-c", `mcp_servers.${n}.command=${JSON.stringify(command)}`,
            "-c", `mcp_servers.${n}.args=[${JSON.stringify(n)}]`,
            "-c", `mcp_servers.${n}.startup_timeout_sec=30`,
            "-c", `mcp_servers.${n}.tool_timeout_sec=${TOOL_TIMEOUT_SEC}`,
          ]),
          ...launch.args,
        ],
      };
    case "pi":
      return launch;
    case "opencode": {
      const config = JSON.parse(launch.env.OPENCODE_CONFIG_CONTENT ?? "{}") as Record<string, unknown>;
      // timeout: how long OpenCode waits for the server's tool list (its default, 5 s, is short for a cold start).
      const mcp = Object.fromEntries(names.map((n) => [n, { type: "local", command: [command, n], enabled: true, timeout: 30_000 }]));
      return { ...launch, env: { ...launch.env, OPENCODE_CONFIG_CONTENT: JSON.stringify({ ...config, mcp: { ...(config.mcp as object | undefined), ...mcp } }) } };
    }
  }
}
