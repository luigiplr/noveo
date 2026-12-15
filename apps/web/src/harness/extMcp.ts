// Installed packages' extensions for the CLI harnesses: each extension that is on becomes a
// stdio MCP server in the CLI's own config, run by the noveo-mcp host command, which bridges it
// to the extension's sandbox in the page (src/plugins/guestMcp.ts). Claude Code takes --mcp-config,
// Codex `-c mcp_servers.*`, OpenCode its config's `mcp`. pi has no MCP client: it reaches the
// same servers through `noveo-mcp call` in its shell, as any program can.
import type { CliId } from "./catalog";

type Launch = { args: string[]; env: Record<string, string> };

/** The launch with the extensions' servers added; unchanged when there are none or the bridge is unavailable. */
export async function withExtensions(id: CliId, launch: Launch): Promise<Launch> {
  let names: string[];
  let command: string;
  try {
    const m = await import("@/plugins/guestMcp");
    names = (await m.guestServers()).map((s) => s.name);
    if (!names.length) return launch;
    await m.addGuestMcp();
    command = m.GUEST_MCP_PATH;
  } catch (e) {
    console.warn("[harness] extensions aren't available to the CLI:", (e as Error).message);
    return launch;
  }
  switch (id) {
    case "pi":
      return launch;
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
          ]),
          ...launch.args,
        ],
      };
    case "opencode": {
      const config = JSON.parse(launch.env.OPENCODE_CONFIG_CONTENT ?? "{}") as Record<string, unknown>;
      const mcp = Object.fromEntries(names.map((n) => [n, { type: "local", command: [command, n], enabled: true }]));
      return { ...launch, env: { ...launch.env, OPENCODE_CONFIG_CONTENT: JSON.stringify({ ...config, mcp: { ...(config.mcp as object | undefined), ...mcp } }) } };
    }
  }
}
