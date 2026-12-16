// While an agent on this computer or the browser's own (src/webMcp) is building, opening a project or asking to publish in this tab
// (src/outsideAgents/bridge.ts), a bar at the top says who it is and offers Stop. Reads (the
// project list, a file, the preview's address) are quick and change nothing, so they don't show.
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { StatusDot } from "@/components/ui/status-dot";
import { resumeOutsideAgents, stopCall, useOutsideAgents } from "@/outsideAgents/bridge";
import { EXCLUSIVE, type AgentTool } from "@/outsideAgents/protocol";
import { startWebMcp } from "@/webMcp";

const DOING: Partial<Record<AgentTool, string>> = { build: "is building in this tab", open_project: "is opening a project", publish: "wants to publish", delete_project: "is deleting a project", restore_version: "is restoring a version", join_session: "is joining a session", leave_session: "is leaving the session" };

export function OutsideAgentBar() {
  const { running } = useOutsideAgents();
  // Agents left on in Settings take calls again after a reload; the browser's own agent gets its tools.
  useEffect(() => { void resumeOutsideAgents().catch(() => {}); void startWebMcp().catch(() => {}); }, []);
  const call = running.find((r) => EXCLUSIVE.has(r.tool));
  if (!call) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top,0px)+0.5rem)] z-50 flex justify-center px-4">
      <div role="status" className="pointer-events-auto flex max-w-full items-center gap-2 rounded-full border bg-popover py-1 pr-1 pl-3 text-xs shadow-md">
        <StatusDot tone="agent" pulse />
        <span className="min-w-0 truncate"><span className="font-medium">{call.caller}</span> {DOING[call.tool]}</span>
        <Button variant="outline" size="xs" className="rounded-full" onClick={() => stopCall(call.id)}>Stop</Button>
      </div>
    </div>
  );
}
