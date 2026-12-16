// Settings → Computer → Agents: the browser's own agent (WebMCP, src/webMcp), on unless turned
// off here; and an agent on this computer (Claude Code, Cursor…) asking this tab to build, through
// the menu bar app's MCP endpoint (apps/relay/src-tauri/src/mcp.rs). That one is off by default;
// each agent gets a token of its own, made after the menu bar app asks, and revocable here.
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { agentsStatus, newAgentToken, revokeAgentToken, setAgentsOn, useOutsideAgents, type AgentsStatus } from "@/outsideAgents/bridge";
import { claudeCommand, codexToml, mcpJson, MCP_PORT } from "@/outsideAgents/protocol";
import { setWebMcpOn, useWebMcp, webMcpSupported } from "@/webMcp";
import { ago } from "@/ui/checkpointList";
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
  const [name, setName] = useState("");
  const [made, setMade] = useState<{ name: string; token: string } | null>(null);
  const { elsewhere } = useOutsideAgents();

  useEffect(() => {
    let gone = false;
    void agentsStatus().then((s) => { if (!gone) setStatus(s); });
    return () => { gone = true; };
  }, []);

  async function act(run: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try { await run(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const toggle = (on: boolean) => act(async () => {
    let next = await setAgentsOn(on);
    // The endpoint takes a moment to open its port: look again before saying it couldn't.
    if (next.enabled && !next.listening) { await new Promise((r) => setTimeout(r, 600)); next = (await agentsStatus()) ?? next; }
    setStatus(next);
    if (!on) setMade(null);
  });
  const make = () => act(async () => {
    const label = name.trim() || "Claude Code";
    const out = await newAgentToken(label);
    if (!out) { setError("Not allowed in the menu bar app."); return; }
    setMade({ name: label, token: out.token });
    setName("");
    setStatus(await agentsStatus());
  });
  const revoke = (id: string) => act(async () => { setStatus(await revokeAgentToken(id)); });

  if (status === undefined) return <Spinner className="size-4" />;
  if (status === null) return <p className="text-xs text-muted-foreground">Update the menu bar app to use agents.</p>;

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-3 rounded-xl border p-3.5">
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-sm font-medium">Allow agents on this computer</p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Off by default. When it's on, the menu bar app listens at 127.0.0.1:{MCP_PORT}, which only this computer can reach. Only an agent with a token you make here gets in. Web pages can't.
          </p>
        </div>
        <Switch checked={status.enabled} disabled={busy} onCheckedChange={(on) => void toggle(on)} aria-label="Allow agents on this computer" />
      </div>

      {status.enabled && (
        <>
          {elsewhere && <p className="text-xs text-warn">Another Noveo tab is taking requests. Close it to use this one.</p>}
          {!status.listening && !busy && <p className="text-xs text-destructive">The menu bar app couldn't open port {MCP_PORT}. Another program may be using it.</p>}

          <div className="space-y-2 rounded-xl border p-3.5">
            <p className="text-sm font-medium">Tokens</p>
            {status.tokens.length ? (
              <ul className="divide-y">
                {status.tokens.map((t) => (
                  <li key={t.id} className="flex items-center gap-2 py-1.5">
                    <span className="min-w-0 flex-1 truncate text-xs">{t.name}</span>
                    <span className="shrink-0 text-2xs text-muted-foreground">{t.used ? `Used ${ago(t.used)}` : "Not used yet"}</span>
                    <Button size="xs" variant="ghost" className="text-muted-foreground hover:text-destructive" disabled={busy} onClick={() => void revoke(t.id)}>Revoke</Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">No agents yet.</p>
            )}
            <form className="flex flex-wrap items-center gap-2 pt-1" onSubmit={(e) => { e.preventDefault(); void make(); }}>
              <Input className="h-8 min-w-0 flex-1 basis-40 text-xs" placeholder="Claude Code" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} aria-label="Agent name" />
              <Button type="submit" size="sm" className="h-8" disabled={busy}>{busy && <Spinner />}New token</Button>
            </form>
            <p className="text-2xs text-muted-foreground">The menu bar app asks you to allow each one.</p>
          </div>

          {made && (
            <div className="space-y-2 rounded-xl border bg-surface/60 p-3.5">
              <p className="text-xs">Token for <span className="font-medium">{made.name}</span>. Copy it now: it isn't shown again or kept in this browser.</p>
              <CopyLine label="Claude Code" text={claudeCommand(made.token)} />
              <CopyLine label="ChatGPT and Codex, in ~/.codex/config.toml" text={codexToml(made.token)} />
              <CopyLine label="Cursor and other MCP clients" text={mcpJson(made.token).replace(/\s*\n\s*/g, " ")} />
              <CopyLine label="Token" text={made.token} />
            </div>
          )}
        </>
      )}
      {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
    </div>
  );
}
