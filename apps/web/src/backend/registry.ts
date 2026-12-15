// Backends a project can link to (Settings → Backend), one registry entry each. Supabase and
// Neon are built in and registered here; an extension's backends register beside them
// (src/plugins/). The connect flows stay in ./connect.ts and BackendSettings.tsx; what run_sql,
// the agent's line and disconnecting need is read from here.
import { Registry } from "@/registry";
import { backendLine, dashboardUrl, ENV_NAMES, PROVIDER_LABEL, TOKEN_URL, type BackendLink } from "./format";

export type Backend = {
  id: string;
  label: string;
  /** Where the visitor makes the token the card asks for. */
  tokenUrl: string;
  /** The variables a link puts in .env.local. */
  envNames: string[];
  dashboard(link: Pick<BackendLink, "id">): string;
  /** The agent's one line about the linked project. */
  line(link: BackendLink): string;
  /** run_sql: what the tool says, where migrations go, and running it. */
  sql: {
    description: string;
    migrations: string;
    run(link: BackendLink, token: string, sql: string): Promise<unknown>;
  };
};

export const backends = new Registry<Backend>("backend");

backends.register({
  id: "supabase",
  label: PROVIDER_LABEL.supabase,
  tokenUrl: TOKEN_URL.supabase,
  envNames: ENV_NAMES.supabase,
  dashboard: (link) => dashboardUrl({ provider: "supabase", id: link.id }),
  line: backendLine,
  sql: {
    description: "Runs SQL on the connected Supabase project's database as its owner and returns the rows. With name, it also saves the SQL as supabase/migrations/<timestamp>_<name>.sql once it has run: use that for every schema change (tables, policies, functions). Several statements may go in one call.",
    migrations: "supabase/migrations",
    run: async (link, token, sql) => (await import("./supabase")).supabaseQuery(token, link.id, sql),
  },
});

backends.register({
  id: "neon",
  label: PROVIDER_LABEL.neon,
  tokenUrl: TOKEN_URL.neon,
  envNames: ENV_NAMES.neon,
  dashboard: (link) => dashboardUrl({ provider: "neon", id: link.id }),
  line: backendLine,
  sql: {
    description: "Runs one SQL statement on the connected Neon database and returns the rows. With name, it also saves the SQL as db/migrations/<timestamp>_<name>.sql once it has run: use that for every schema change. One statement per call.",
    migrations: "db/migrations",
    run: async (link, _token, sql) => (await import("./neon")).neonQuery(link.databaseUrl ?? "", sql),
  },
});
