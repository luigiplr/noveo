// While an agent on this computer or the browser's own (src/webMcp) is building, opening a project
// or asking to publish in this tab (src/outsideAgents/bridge.ts), a bar at the top says who it is,
// how long it's been at it, and offers Stop. When it ends the bar stays, saying what happened,
// until the person closes it (kept across a reload). Reads (the project list, a file, the
// preview's address) are quick and change nothing, so they don't show.
import { useEffect, useState } from "react";
import Check from "lucide-react/icons/check";
import CircleStop from "lucide-react/icons/circle-stop";
import TriangleAlert from "lucide-react/icons/triangle-alert";
import X from "lucide-react/icons/x";
import { Button } from "@/components/ui/button";
import { dismissLast, resumeOutsideAgents, stopCall, useOutsideAgents, type FinishedCall } from "@/outsideAgents/bridge";
import { EXCLUSIVE, type AgentTool } from "@/outsideAgents/protocol";
import { ago } from "@/ui/checkpointList";
import { cn } from "@/ui/utils";
import { startWebMcp } from "@/webMcp";
import { AgentMark } from "./AgentMark";

const DOING: Partial<Record<AgentTool, string>> = { build: "is building in this tab", open_project: "is opening a project", publish: "wants to publish", delete_project: "is deleting a project", restore_version: "is restoring a version", join_session: "is joining a session", leave_session: "is leaving the session" };
const DID: Partial<Record<AgentTool, string>> = { build: "built in this tab", open_project: "opened a project", publish: "asked to publish", delete_project: "deleted a project", restore_version: "restored a version", join_session: "joined a session", leave_session: "left the session" };

/** Seconds since `from`, as 0:42 or 3:05, ticking. */
function Elapsed({ from }: { from: number }) {
  const [now, setNow] = useState(from);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const s = Math.max(0, Math.floor((now - from) / 1000));
  return <span className="text-muted-foreground tabular-nums">{Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}</span>;
}

/** When the last call ended, kept fresh while the note shows. */
function Ago({ at }: { at: number }) {
  // Starts from the end itself ("just now"), which is right for the first 45 seconds.
  const [now, setNow] = useState(at);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  return <span className="text-muted-foreground">{ago(at, now)}</span>;
}

function Ended({ last }: { last: FinishedCall }) {
  const Icon = last.outcome === "done" ? Check : last.outcome === "stopped" ? CircleStop : TriangleAlert;
  const text = last.outcome === "done" ? DID[last.tool] : last.outcome === "stopped" ? "was stopped" : "couldn't finish";
  return (
    <>
      <Icon aria-hidden className={cn("size-3.5 shrink-0", last.outcome === "failed" ? "text-destructive" : "text-muted-foreground")} />
      <span className="min-w-0 truncate"><span className="font-medium">{last.caller}</span> {text}</span>
      <Ago at={last.ended} />
      <Button variant="ghost" size="icon-xs" className="rounded-full text-muted-foreground" aria-label="Close" onClick={dismissLast}><X /></Button>
    </>
  );
}

export function OutsideAgentBar() {
  const { running, last } = useOutsideAgents();
  // Agents left on in Settings take calls again after a reload; the browser's own agent gets its tools.
  useEffect(() => { void resumeOutsideAgents().catch(() => {}); void startWebMcp().catch(() => {}); }, []);
  const call = running.find((r) => EXCLUSIVE.has(r.tool));
  if (!call && !last) return null;
  return (
    <>
    {/* A thin edge round the whole tab while an agent works in it, fainter once it's done; it goes with the bar. */}
    <div aria-hidden className={cn("pointer-events-none fixed inset-0 z-50 animate-in border-2 transition-colors duration-500 fade-in", call ? "border-agent/55" : "border-agent/20")} />
    <div className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top,0px)+0.5rem)] z-50 flex justify-center px-4">
      <div
        role="status"
        className="pointer-events-auto flex h-9 max-w-full animate-in items-center gap-2.5 rounded-full border bg-popover/95 pr-1.5 pl-3.5 text-xs shadow-lg backdrop-blur fade-in slide-in-from-top-2"
      >
        {call ? (
          <>
            <AgentMark caller={call.caller} />
            <span className="min-w-0 truncate"><span className="font-medium">{call.caller}</span> {DOING[call.tool]}</span>
            <Elapsed from={call.startedAt} />
            <Button variant="outline" size="xs" className="rounded-full" onClick={() => stopCall(call.id)}>Stop</Button>
          </>
        ) : last ? <Ended last={last} /> : null}
      </div>
    </div>
    </>
  );
}
