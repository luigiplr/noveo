// noveo.dev/agents: setting up ChatGPT, Codex, Claude Code or Cursor to build in Noveo through
// Noveo Relay (src/landing/AgentsPage.tsx), prerendered. Its button opens the app on Settings →
// Computer → Agents (/app?settings=agents).
import { AGENTS_LEDE, AGENTS_TITLE, AgentsPage } from "@/landing/AgentsPage";
import { fuller, keywords, openGraph } from "@/seo";

const title = `${AGENTS_TITLE} · Noveo`;
const description = fuller(AGENTS_LEDE, "Free and open source, through Noveo Relay on your own computer.");

export const metadata = {
  title, description, alternates: { canonical: "/agents" },
  keywords: keywords("ChatGPT MCP app builder", "Codex MCP server", "Claude Code MCP app builder", "Cursor MCP", "AI agent builds apps in the browser"),
  openGraph: openGraph(title, description, "/agents"),
};

export default function Page() {
  return <AgentsPage />;
}
