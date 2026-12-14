// security_check (src/security): the pre-publish security check, for the agent.
import type { HostTool } from "./types";

export function securityTool(): HostTool {
  return {
    name: "security_check",
    description: "Checks the app for security problems before it goes live: keys and tokens in browser code, public/ or the source, secret NEXT_PUBLIC_ variables, .env files Git would commit, Supabase tables anyone can read or change, route handlers and server actions that write without an auth check, raw HTML from user input, SQL built from strings, open CORS with credentials, and dependencies with known vulnerabilities. Each finding has a level (must fix, should fix, note), a file and line, and a fix. Run it before publishing and after fixing; fix every must fix.",
    idempotent: true,
    inputSchema: { type: "object", properties: {} },
    async execute(_input, ctx) {
      const [{ runSecurityCheck }, { formatReport }] = await Promise.all([import("@/security"), import("@/security/report")]);
      return formatReport(await runSecurityCheck({ signal: ctx.signal }));
    },
  };
}
