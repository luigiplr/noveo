// Settings → Computer → Agents: the browser's own agent (WebMCP, src/webMcp), on unless turned
// off here; and an agent on this computer (Claude Code, Cursor…) asking this tab to build, through
// the menu bar app's MCP endpoint (apps/relay/src-tauri/src/mcp.rs). That one is off by default
// and, by the owner's choice, takes no token: while it's on, any agent on this computer gets in.
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { agentsStatus, setAgentsOn, useOutsideAgents, type AgentsStatus } from "@/outsideAgents/bridge";
import { claudeCommand, codexToml, mcpJson, MCP_PORT } from "@/outsideAgents/protocol";
import { setWebMcpOn, useWebMcp, webMcpSupported } from "@/webMcp";
import { Lead } from "./Lead";
import { CopyLine } from "./NetworkWays";
import { useRelayUp } from "./useRelayUp";

export function LocalAgentsSettings({ onNetwork }: { onNetwork: () => void }) {
  const up = useRelayUp();
  return (
    <div className="space-y-4">
      <Lead>Let an agent use this tab: the one built into your browser, or one on this computer like ChatGPT, Codex, Claude Code or Cursor. The work runs here, in this browser.</Lead>
      <BrowserAgent />
      {up === null ? (
        <Spinner className="size-4" />
      ) : up ? (
        <Agents />
      ) : (
        <div className="flex items-center gap-3 rounded-xl border p-3.5">
          <p className="min-w-0 flex-1 text-xs text-muted-foreground">Agents on this computer need the menu bar app, connected to it.</p>
          <Button variant="outline" size="sm" onClick={onNetwork}>Set it up</Button>
        </div>
      )}
    </div>
  );
}

/** The browser's own agent, through WebMCP (src/webMcp): no menu bar app needed. */
function BrowserAgent() {
  const { on } = useWebMcp();
  const supported = webMcpSupported();
  return (
    <div className="flex items-start gap-3 rounded-xl border p-3.5">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-sm font-medium">Allow your browser's agent</p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {supported
            ? "On by default. The agent built into this browser can do what you can in this tab, while the tab is open."
            : "This browser doesn't offer it. ChatGPT's browser does, and Chrome with WebMCP turned on."}
        </p>
      </div>
      <Switch checked={on} disabled={!supported} onCheckedChange={setWebMcpOn} aria-label="Allow your browser's agent" />
    </div>
  );
}

function Agents() {
  const [status, setStatus] = useState<AgentsStatus | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { elsewhere } = useOutsideAgents();

  useEffect(() => {
    let gone = false;
    void agentsStatus().then((s) => { if (!gone) setStatus(s); });
    return () => { gone = true; };
  }, []);

  const toggle = async (on: boolean) => {
    setBusy(true);
    setError(null);
    try {
      let next = await setAgentsOn(on);
      // The endpoint takes a moment to open its port: look again before saying it couldn't.
      if (next.enabled && !next.listening) { await new Promise((r) => setTimeout(r, 600)); next = (await agentsStatus()) ?? next; }
      setStatus(next);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  if (status === undefined) return <Spinner className="size-4" />;
  if (status === null) return <p className="text-xs text-muted-foreground">Update the menu bar app to use agents.</p>;

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-3 rounded-xl border p-3.5">
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-sm font-medium">Allow agents on this computer</p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Off by default. When it's on, any agent on this computer can use this tab at 127.0.0.1:{MCP_PORT}. Web pages and other devices can't.
          </p>
        </div>
        <Switch checked={status.enabled} disabled={busy} onCheckedChange={(on) => void toggle(on)} aria-label="Allow agents on this computer" />
      </div>

      {status.enabled && (
        <>
          {elsewhere && <p className="text-xs text-warn">Another Noveo tab is taking requests. Close it to use this one.</p>}
          {!status.listening && !busy && <p className="text-xs text-destructive">The menu bar app couldn't open port {MCP_PORT}. Another program may be using it.</p>}
          <div className="space-y-2 rounded-xl border p-3.5">
            <p className="text-sm font-medium">Add Noveo to your agent</p>
            <CopyLine label="Claude Code" text={claudeCommand()} />
            <CopyLine label="ChatGPT and Codex, in ~/.codex/config.toml" text={codexToml()} />
            <CopyLine label="Cursor and other MCP clients" text={mcpJson().replace(/\s*\n\s*/g, " ")} />
          </div>
        </>
      )}
      {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
    </div>
  );
}
