// Shared sessions in the top bar and around the app: the Share button (two cursors before a
// session, everyone else's faces and the code during one) that opens the share sheet
// (ShareSheet.tsx), the badge over the preview, and who has a file open.
import { useState } from "react";
import { Lock } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { StatusDot } from "@/components/ui/status-dot";
import { useFactory } from "@/ui/factory";
import { cn } from "@/ui/utils";
import { shortCode, useCollab } from "@/collab/session";
import { COLORS, colorFor } from "@/collab/identity";
import { lazyDialog, OnceOpen } from "../lazyDialog";
import { Avatar } from "./Avatar";

// The share sheet loads the first time it opens, or on hover, focus or idle before that.
const ShareSheet = lazyDialog(() => import("./ShareSheet").then((m) => m.ShareSheet));

export { Avatar };

/** The pointer the people here see of each other over the preview (Pointers.tsx). */
const CURSOR = "M3 3 L22.5 10.6 Q14.6 14.6 10.6 22.5 Z";

/**
 * The top bar's Share button. Before a session: two cursors, yours and another's, that step
 * apart on hover. While live: the faces of everyone else here and the session's code, on green.
 * Either way it opens the share sheet.
 */
export function ShareButton() {
  const phase = useCollab((s) => s.phase);
  const code = useCollab((s) => s.code);
  const peers = useCollab((s) => s.peers);
  const name = useCollab((s) => s.name);
  const linuxReady = useFactory((s) => s.linuxReady);
  const [open, setOpen] = useState(false);
  if (phase === "joining") return null;
  const live = phase === "live" && !!code;
  const others = peers.filter((p) => !p.self);
  const here = `${peers.length} ${peers.length === 1 ? "person" : "people"} here`;
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => setOpen(true)}
            onPointerEnter={ShareSheet.preload}
            onFocus={ShareSheet.preload}
            disabled={!linuxReady && phase === "idle"}
            aria-label={live ? `Shared live, ${here}` : "Share"}
            className={cn(
              "group/share mr-2 flex h-7 items-center gap-1.5 rounded-full text-ui font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50",
              live ? cn("bg-ok/12 pr-2.5 text-ok hover:bg-ok/18", others.length ? "pl-1" : "pl-2.5") : "bg-muted pr-3 pl-2 text-foreground hover:bg-accent",
            )}
          >
            {live ? (
              <>
                {others.length > 0 && (
                  <span className="flex">
                    {others.slice(0, 3).map((p, i) => <Avatar key={p.id} name={p.name} color={p.color} size={20} className={cn("animate-in fade-in duration-300", i > 0 && "-ml-1.5")} />)}
                  </span>
                )}
                <StatusDot tone="ok" />
                <span className="font-mono text-xs">{shortCode(code)}</span>
              </>
            ) : (
              <><Cursors color={colorFor(name || "Guest")} />Share</>
            )}
          </button>
        </TooltipTrigger>
        <TooltipContent>{live ? `Live · ${here}` : "Work on this together"}</TooltipContent>
      </Tooltip>
      <OnceOpen open={open} preload={ShareSheet.preload}><ShareSheet open={open} onOpenChange={setOpen} /></OnceOpen>
    </>
  );
}

/** Two pointers, yours and the next colour along, as the people here see each other. */
function Cursors({ color }: { color: string }) {
  const other = COLORS[(COLORS.indexOf(color) + 4) % COLORS.length];
  const glyph = "absolute size-3.5 transition-transform duration-200 ease-out motion-reduce:transition-none";
  return (
    <span aria-hidden className="relative h-4 w-5 shrink-0">
      <svg viewBox="0 0 26 26" className={cn(glyph, "top-0 left-0 group-hover/share:-translate-x-px group-hover/share:-translate-y-px")}>
        <path d={CURSOR} fill={color} stroke="var(--muted)" strokeWidth="3" strokeLinejoin="round" />
      </svg>
      <svg viewBox="0 0 26 26" className={cn(glyph, "top-[3px] left-[7px] group-hover/share:translate-x-0.5 group-hover/share:translate-y-px")}>
        <path d={CURSOR} fill={other} stroke="var(--muted)" strokeWidth="3" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

/** "Direct and encrypted · 3 people", over the preview's corner while a session is live. */
export function SessionBadge() {
  const phase = useCollab((s) => s.phase);
  const n = useCollab((s) => s.peers.length);
  const relayed = useCollab((s) => s.peers.some((p) => p.link === "relay"));
  if (phase !== "live") return null;
  return (
    <div className="pointer-events-none absolute bottom-3.5 left-4 z-20 flex items-center gap-1.5 rounded-full bg-background/85 px-2.5 py-1 text-2xs text-muted-foreground shadow-sm backdrop-blur">
      <Lock className="size-3" />
      {relayed ? "Encrypted, partly through a relay" : "Direct and encrypted"} · {n} {n === 1 ? "person" : "people"}
    </div>
  );
}

/** In the file tree: a dot for each person with the file open, and "agent" while a turn edits it. */
export function FileDots({ path }: { path: string }) {
  // A string from the store, so the selector's result stays the same between renders.
  const here = useCollab((s) => (s.phase === "live" ? JSON.stringify(s.peers.filter((p) => p.file === path).map((p) => [p.id, p.color, p.self ? "You" : p.name])) : ""));
  const agent = useCollab((s) => s.phase === "live" && s.peers.some((p) => !!p.doing && p.doing.endsWith(` ${path}`)));
  const people = here ? (JSON.parse(here) as [number, string, string][]) : [];
  if (!people.length && !agent) return null;
  return (
    <span className="flex shrink-0 items-center gap-1">
      {agent && <span className="text-2xs text-agent">agent</span>}
      {people.map(([id, color, name]) => <span key={id} title={name} className="size-2 rounded-full" style={{ background: color }} />)}
    </span>
  );
}
