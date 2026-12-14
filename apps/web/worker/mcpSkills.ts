// /mcp/skills: Noveo's built-in guides (packages/guest/skills) for MCP clients outside the
// browser, such as Claude Code (`claude mcp add --transport http noveo https://noveo.dev/mcp/skills`).
// Same skills extension as the in-tab server (src/mcp/skillEntries.ts), over the SDK's stateless
// Streamable HTTP handler: a fresh server per request, no sessions. Read-only and public: it
// serves only the files bundled into this Worker. Guides a person added live in their browser
// and never reach it.
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { attachSkills, servedSkills, type Served } from "../src/mcp/skillEntries.ts";

const PATH = "/mcp/skills";
const BASE_URI = "skill://noveo/";

/**
 * Any origin may call it: it is unauthenticated, read-only and holds no one's data. The request's
 * own headers are echoed on a preflight, so a client's MCP headers pass whatever they're named.
 */
function cors(res: Response, request: Request): Response {
  res.headers.set("Access-Control-Allow-Origin", "*");
  res.headers.set("Access-Control-Expose-Headers", "Mcp-Session-Id, Mcp-Protocol-Version");
  res.headers.set("Cross-Origin-Resource-Policy", "cross-origin");
  if (request.method === "OPTIONS") {
    res.headers.set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    res.headers.set("Access-Control-Allow-Headers", request.headers.get("access-control-request-headers") ?? "content-type, accept, mcp-protocol-version");
    res.headers.set("Access-Control-Max-Age", "86400");
  }
  return res;
}

/** The endpoint, serving the guides `load` returns (built once per isolate). */
export function createSkillsMcp(load: () => Promise<Iterable<{ path: string; files: Record<string, string> }>>) {
  let built: Promise<Map<string, Served>> | null = null;
  const served = () => (built ??= load().then((guides) => servedSkills(guides, BASE_URI, (path, e) => console.warn(`[mcp/skills] ${path} skipped:`, e.message))));
  const handler = createMcpHandler(
    () => {
      const server = new McpServer({ name: "noveo-skills", title: "Noveo's guides", version: "1.0.0" });
      attachSkills(server, served, BASE_URI);
      return server;
    },
    { onerror: (e) => console.warn("[mcp/skills]", e.message) },
  );
  return {
    /** Null for any other path. */
    async serve(request: Request): Promise<Response | null> {
      if (new URL(request.url).pathname !== PATH) return null;
      if (request.method === "OPTIONS") return cors(new Response(null, { status: 204 }), request);
      return handler.fetch(request);
    },
    /** CORS for a response from `serve`, after the Worker's own headers are set. */
    cors,
  };
}
