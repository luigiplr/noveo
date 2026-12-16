// The shared chat's own pieces: who asked, the turn someone else's tab is running, your asks
// waiting in the room's queue, and the composer's words while you wait.
import X from "lucide-react/icons/x";
import { useAuiState } from "@assistant-ui/react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { getCollab, present, useCollab, unask, chooseOwnerAi, type CollabState } from "@/collab/session";
import { waiting } from "@/collab/turns";
import { useElapsed } from "../useElapsed";
import { Avatar } from "./People";
import { AGENT_SENDER } from "@/outsideAgents/protocol";
import { AgentMark } from "../AgentMark";
import { Button } from "@/components/ui/button";

/** Above a shared chat's message: who asked, and on whose AI when it wasn't theirs. */
export function AskedBy() {
  const by = useAuiState((s) => (s.message.metadata?.custom as { by?: { name: string; color: string } } | undefined)?.by);
  const ai = useAuiState((s) => (s.message.metadata?.custom as { ai?: string } | undefined)?.ai);
  const me = useCollab((s) => s.me?.name);
  if (!by) return null;
  // An agent on this computer (src/outsideAgents) asked: its own mark and name, quiet like your own.
  if (by.color === AGENT_SENDER) return (
    <span className="flex items-center gap-1.5 text-2xs text-muted-foreground">
      <AgentMark caller={by.name} className="size-3 text-muted-foreground" />
      <span className="font-medium">{by.name}</span>
    </span>
  );
  const mine = by.name === me;
  return (
    <span className="flex items-center gap-1.5 text-2xs" style={mine ? undefined : { color: `color-mix(in oklch, ${by.color} 45%, var(--foreground))` }}>
      {!mine && <Avatar name={by.name} color={by.color} size={16} className="shadow-none" />}
      <span className={mine ? "text-muted-foreground" : "font-medium"}>{mine ? "You" : by.name}</span>
      {ai && <span className="text-muted-foreground">· on {ai}'s AI</span>}
    </span>
  );
}

/** The turn running in someone else's tab, the asks you queued, and asks waiting on the owner's AI. */
export function RoomTurn() {
  const live = useCollab((s) => s.phase === "live");
  const turns = useCollab((s) => s.turns);
  const me = useCollab((s) => s.me?.id);
  const peers = useCollab((s) => s.peers);
  const owner = useCollab((s) => s.owner);
  const ownerAi = useCollab((s) => s.ownerAi);
  const running = turns.running;
  const elapsed = useElapsed(running && running.runner.id !== me ? running.startedAt : null);
  if (!live) return null;
  const room = { owner: owner?.id ?? -1, sharing: !!ownerAi?.sharing, present: new Set(peers.map((p) => p.id)) };
  const stuck = waiting(turns, room).filter((a) => a.by.id === me);
  // An ask that starts at once never shows as queued.
  const mine = turns.queue.filter((a) => a.by.id === me && !stuck.includes(a)).filter((_, i) => running || i > 0);
  const doing = running ? peers.find((p) => p.id === running.runner.id)?.doing : null;
  const color = running?.ask.by.color ?? "var(--agent)";
  return (
    <>
      {running && running.runner.id !== me && (
        <div className="mb-2 flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-xs" style={{ borderColor: `color-mix(in oklch, ${color} 30%, transparent)`, background: `color-mix(in oklch, ${color} 8%, transparent)` }}>
          <span className="size-[7px] shrink-0 rounded-full motion-safe:animate-pulse" style={{ background: color }} aria-hidden />
          <span className="min-w-0 flex-1 truncate">
            Working on {running.ask.by.id === me ? "your" : `${running.ask.by.name}'s`} ask
            {running.ask.ai === "shared" && running.ask.by.id !== running.runner.id ? ` · on ${running.runner.name}'s AI` : ""}
            {doing ? ` · ${doing}` : ""}
          </span>
          <span className="font-mono text-muted-foreground tabular-nums">{elapsed}</span>
        </div>
      )}
      {stuck.length > 0 && (
        <div className="mb-2 rounded-xl border border-warn/30 bg-warn/8 px-3 py-2.5 text-xs">{owner?.name}'s AI isn't available. Use your own, or wait.</div>
      )}
      {mine.map((a) => (
        <div key={a.id} className="mb-2 flex items-center gap-2 rounded-xl border border-dashed px-3 py-2 text-xs text-muted-foreground">
          <span className="shrink-0">Queued</span>
          <span className="min-w-0 flex-1 truncate text-foreground">{a.text}</span>
          <Button type="button" variant="ghost" size="icon-xs" onClick={() => unask(a.id)} aria-label="Take it back" className="size-4.5 rounded hover:text-foreground"><X className="size-3.5" /></Button>
        </div>
      ))}
    </>
  );
}

/** The composer's placeholder while someone else's turn runs, or null. */
export const roomPlaceholder = (s: CollabState): string | null => {
  const r = s.turns.running;
  if (s.phase !== "live" || !r || r.runner.id === s.me?.id) return null;
  return `Ask next. It runs after ${r.ask.by.id === s.me?.id ? "your" : `${r.ask.by.name}'s`} turn.`;
};

/** The composer's model label on the owner's AI: their model, read-only; "Use my own AI" if you have one. */
export function OwnersModel({ hasOwn }: { hasOwn: boolean }) {
  const ai = useCollab((s) => s.ownerAi);
  const owner = useCollab((s) => s.owner?.name ?? "");
  const text = `${ai?.model ?? "Model"} · ${owner}'s AI`;
  const cls = "min-w-0 truncate rounded-md px-1.5 py-0.5 text-xs text-muted-foreground";
  if (!hasOwn) return <span className={cls} title={`Only ${owner} can change it`}>{text}</span>;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button type="button" className={`${cls} transition-colors hover:bg-accent hover:text-foreground data-[state=open]:bg-accent`}>{text}</button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-56">
        <DropdownMenuItem onSelect={() => chooseOwnerAi(false)} className="text-ui">Use my own AI</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

let typingTimer: ReturnType<typeof setTimeout> | undefined;
/** You typed in the composer: others see it for a few seconds. */
export function noteTyping() {
  if (getCollab().phase !== "live") return;
  present("typing", true);
  clearTimeout(typingTimer);
  typingTimer = setTimeout(() => present("typing", false), 3000);
}

/** "Sam is typing", in the composer's footer. */
export function TypingNote() {
  const who = useCollab((s) => (s.phase === "live" ? s.peers.filter((p) => !p.self && p.typing).map((p) => p.name).join(", ") : ""));
  const color = useCollab((s) => s.peers.find((p) => !p.self && p.typing)?.color ?? "");
  if (!who) return null;
  return (
    <span className="mr-1 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground animate-in fade-in">
      <Avatar name={who} color={color} size={14} className="shadow-none" />
      <span className="truncate">{who} {who.includes(",") ? "are" : "is"} typing</span>
    </span>
  );
}
