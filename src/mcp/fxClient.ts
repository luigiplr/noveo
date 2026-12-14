// libfx's MCP adapter (libfx/mcp, 0.0.20) is typed against the MCP SDK v1 client:
// callTool(params, resultSchema?, { signal }). SDK v2's Client takes callTool(params, options),
// so handing it over as-is would drop the turn's abort signal (libfx passes it third). This maps
// the calls the adapter makes onto a v2 Client. Drop it once libfx speaks v2.
import type { Client } from "@modelcontextprotocol/client";
import type { McpClient } from "libfx/mcp";

export function fxClient(client: Client): McpClient {
  return {
    listTools: (params) => client.listTools(params),
    callTool: (params, _resultSchema, options) =>
      client.callTool(params as Parameters<Client["callTool"]>[0], options?.signal ? { signal: options.signal } : undefined),
    getServerVersion: () => client.getServerVersion(),
    readResource: (params) => client.readResource(params),
    getPrompt: (params) => client.getPrompt(params),
    close: () => client.close(),
  };
}
