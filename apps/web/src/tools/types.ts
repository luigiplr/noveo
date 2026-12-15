// A host tool as libfx takes it (createFxAgent's `tools`): the agent's own tools beside the MCP ones.
// The shared ones (./shared.ts) also reach the CLI harnesses as the noveo MCP server (src/mcp/noveoServer.ts).
export type HostTool = {
  name: string;
  description: string;
  /** Safe for libfx to run again (it only reads). */
  idempotent: boolean;
  inputSchema: object;
  /** false: calls may run side by side (libfx runs a tool that may write alone, one call after another). */
  writes?: boolean;
  execute(input: unknown, ctx: { signal?: AbortSignal; executionId?: string; [k: string]: unknown }): Promise<unknown>;
};
