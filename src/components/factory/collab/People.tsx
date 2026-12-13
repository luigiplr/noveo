// Shared sessions in the top bar: the Live pill, who is here, and the Share button with its
// popover (the code, the link, the people, the shared AI, stop or leave).
import { useEffect, useState } from "react";
import { Check, Copy, Loader2, Lock, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, NO_AUTOFILL } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useFactory } from "@/ui/factory";
import { setupOf } from "@/components/factory/chat/setupCheck";
import { cn } from "@/ui/utils";
import {
  inviteLink, savedName, setName, shareAi, sharesAi, shortCode, startSharing, stopSharing, useCollab, type Peer,
} from "@/collab/session";
import { openLeave } from "./JoinDialog";

/** Someone's round initial in their colour. */
export function Avatar({ name, color, size = 26, ring, className }: { name: string; color: string; size?: number; ring?: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("grid shrink-0 place-items-center rounded-full font-semibold text-black/80 shadow-[0_0_0_2px_var(--background)]", className)}
      style={{ width: size, height: size, background: color, fontSize: Math.round(size * 0.42), ...(ring ? { boxShadow: `0 0 0 2px var(--background), 0 0 0 3.5px ${color}` } : {}) }}
    >
      {(name.trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}

/** "Live · kite-482" and the people here, in the top bar while a session is live. */
export function LiveBar() {
  const phase = useCollab((s) => s.phase);
  const code = useCollab((s) => s.code);
  const peers = useCollab((s) => s.peers);
  if (phase !== "live" || !code) return null;
  const me = peers.find((p) => p.self);
  return (
    <div className="flex items-center gap-2.5">
      <span className="flex h-6 items-center gap-1.5 rounded-full bg-ok/12 px-2.5 text-xs font-medium text-ok">
        <span className="size-1.5 rounded-full bg-ok" aria-hidden />
        Live · {shortCode(code)}
      </span>
      <div className="flex items-center">
        {peers.slice(0, 5).map((p, i) => (
          <Tooltip key={p.id}>
            <TooltipTrigger asChild>
              <span className={cn("animate-in fade-in duration-300", i > 0 && "-ml-1.5")}>
                <Avatar name={p.name} color={p.color} ring={!!me && p.following === me.id} />
              </span>
            </TooltipTrigger>
            <TooltipContent>{label(p, me)}</TooltipContent>
          </Tooltip>
        ))}
        {peers.length > 5 && <span className="-ml-1.5 grid size-[26px] place-items-center rounded-full bg-muted text-[11px] font-medium shadow-[0_0_0_2px_var(--background)]">+{peers.length - 5}</span>}
      </div>
    </div>
  );
}

function label(p: Peer, me?: Peer) {
  if (p.self) return "You";
  if (me && p.following === me.id) return `${p.name}, following you`;
  return p.name;
}

/** The top bar's Share button and its popover. */
export function ShareButton() {
  const phase = useCollab((s) => s.phase);
  const role = useCollab((s) => s.role);
  const linuxReady = useFactory((s) => s.linuxReady);
  const [open, setOpen] = useState(false);
  if (phase === "joining") return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" variant={phase === "live" ? "outline" : "default"} className="h-7 gap-1.5 rounded-md px-2.5 text-[13px]" disabled={!linuxReady && phase === "idle"}>
          <UserPlus className="size-3.5" />
          {role === "guest" ? "Invite" : "Share"}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="w-[min(26rem,calc(100vw-2rem))] p-5">
        {phase === "live" ? <SharePanel onDone={() => setOpen(false)} /> : <StartPanel />}
      </PopoverContent>
    </Popover>
  );
}

/** Before sharing: what it does, your name the first time, and Start. */
function StartPanel() {
  const phase = useCollab((s) => s.phase);
  const error = useCollab((s) => s.error);
  const [name, setNameDraft] = useState(savedName() ?? "");
  const needName = !savedName();
  const go = () => {
    if (needName) { if (!name.trim()) return; setName(name); }
    void startSharing();
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-[15px] font-semibold tracking-tight">Work on this together</h2>
        <p className="text-[13px] leading-relaxed text-muted-foreground">Anyone with the code joins this project live. Each person's own tab runs the app.</p>
      </div>
      {needName && (
        <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">
          Your name
          <Input {...NO_AUTOFILL} autoFocus value={name} maxLength={40} onChange={(e) => setNameDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} placeholder="What others see" className="h-9 text-[13px] text-foreground" />
        </label>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
      <Button onClick={go} disabled={phase === "starting" || (needName && !name.trim())} className="h-9">
        {phase === "starting" ? <><Loader2 className="size-3.5 animate-spin" /> Starting</> : "Start sharing"}
      </Button>
    </div>
  );
}

/** While live: the code, the link, who is here, the shared AI, and the way out. */
function SharePanel({ onDone }: { onDone: () => void }) {
  const code = useCollab((s) => s.code)!;
  const role = useCollab((s) => s.role);
  const peers = useCollab((s) => s.peers);
  const ownerName = useCollab((s) => s.owner?.name ?? "");
  const settings = useFactory((s) => s.settings);
  const [sharing, setSharing] = useState(sharesAi());
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(false), 1600); return () => clearTimeout(t); }, [copied]);
  const link = inviteLink();
  const copy = () => { void navigator.clipboard.writeText(link).then(() => setCopied(true)).catch(() => {}); };
  const hasAi = !setupOf(settings);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-[15px] font-semibold tracking-tight">{role === "owner" ? "Work on this together" : `${ownerName}'s project`}</h2>
        <p className="text-[13px] leading-relaxed text-muted-foreground">Anyone with the code joins this project live. Each person's own tab runs the app.</p>
      </div>
      <div className="flex flex-col items-center gap-1.5 rounded-xl border bg-muted/40 px-4 py-4">
        <span className="text-[11.5px] text-muted-foreground">Session code</span>
        <span className="text-center font-mono text-[22px] font-medium tracking-wide break-all select-all">{code}</span>
        <span className="text-xs text-muted-foreground">They type it at {location.host}/app, under Join</span>
      </div>
      <div className="flex gap-2">
        <Input readOnly value={link.replace(/^https?:\/\//, "")} aria-label="Invite link" onFocus={(e) => e.currentTarget.select()} className="h-9 min-w-0 flex-1 font-mono text-[12px]" />
        <Button onClick={copy} className="h-9 gap-1.5 px-3">
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          {copied ? "Copied" : "Copy link"}
        </Button>
      </div>
      <div className="flex flex-col gap-2.5">
        <span className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">Here now</span>
        {peers.map((p) => (
          <div key={p.id} className="flex items-center gap-2.5 text-[13px]">
            <Avatar name={p.name} color={p.color} size={26} className="shadow-none" />
            <span className="min-w-0 flex-1 truncate">{p.self ? "You" : p.name}</span>
            <span className={cn("text-xs", p.link === "direct" ? "text-ok" : "text-muted-foreground")}>
              {p.owner ? "Started it" : p.self ? "" : p.link === "direct" ? "Direct" : p.link === "relay" ? "Through a relay" : "Connecting"}
            </span>
          </div>
        ))}
      </div>
      {role === "owner" && hasAi && (
        <div className="flex items-start gap-3 rounded-lg border px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <label htmlFor="share-ai" className="text-[13px] font-medium">Share my AI with everyone</label>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Turns from others use your AI and count toward your usage.</p>
          </div>
          <Switch id="share-ai" checked={sharing} onCheckedChange={(on) => { setSharing(on); shareAi(on); }} className="mt-0.5" />
        </div>
      )}
      <div className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
        <Lock className="mt-0.5 size-3.5 shrink-0" />
        <span>Browsers connect straight to each other, encrypted end to end. Model keys never leave the browser they're in.</span>
      </div>
      <div className="flex items-center justify-between border-t pt-3">
        {role === "owner" ? (
          <button type="button" onClick={() => { onDone(); void stopSharing(); }} className="rounded text-[13px] font-medium text-destructive outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50">Stop sharing</button>
        ) : (
          <button type="button" onClick={() => { onDone(); openLeave(); }} className="rounded text-[13px] font-medium text-destructive outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50">Leave</button>
        )}
        <Button variant="outline" size="sm" className="h-8" onClick={onDone}>Done</Button>
      </div>
    </div>
  );
}

/** "Direct and encrypted · 3 people", over the preview's corner while a session is live. */
export function SessionBadge() {
  const phase = useCollab((s) => s.phase);
  const n = useCollab((s) => s.peers.length);
  const relayed = useCollab((s) => s.peers.some((p) => p.link === "relay"));
  if (phase !== "live") return null;
  return (
    <div className="pointer-events-none absolute bottom-3.5 left-4 z-20 flex items-center gap-1.5 rounded-full bg-background/85 px-2.5 py-1 text-[11.5px] text-muted-foreground shadow-sm backdrop-blur">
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
      {agent && <span className="text-[10.5px] text-agent">agent</span>}
      {people.map(([id, color, name]) => <span key={id} title={name} className="size-2 rounded-full" style={{ background: color }} />)}
    </span>
  );
}
