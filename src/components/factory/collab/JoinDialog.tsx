// Joining someone's session (from the project menu, the welcome, or a #join= link), and leaving
// one: keep a copy as your own project, or close it.
import { useEffect, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, NO_AUTOFILL } from "@/components/ui/input";
import { useFactory } from "@/ui/factory";
import { cn } from "@/ui/utils";
import { join, leave, parseCodeInput, savedName, setName, takeJoinLink, useCollab } from "@/collab/session";

const JOIN = "noveo:join", LEAVE = "noveo:leave";
/** Opens the Join dialog, with a code filled in if given. */
export const openJoin = (code?: string) => window.dispatchEvent(new CustomEvent(JOIN, { detail: { code } }));
/** Asks a joiner whether to keep a copy, then leaves. */
export const openLeave = () => window.dispatchEvent(new CustomEvent(LEAVE));

export function JoinDialog() {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [name, setNameDraft] = useState(savedName() ?? "");
  const [auto, setAuto] = useState(false);
  const phase = useCollab((s) => s.phase);
  const error = useCollab((s) => s.error);
  const linuxReady = useFactory((s) => s.linuxReady);
  const needName = !savedName();

  useEffect(() => {
    const onJoin = (e: Event) => { const c = (e as CustomEvent<{ code?: string }>).detail?.code; if (c) setCode(c); setOpen(true); };
    window.addEventListener(JOIN, onJoin);
    // A #join= link opens it, and joins at once when you've a name here already (once Linux is up).
    const linked = takeJoinLink();
    if (linked) { setCode(linked); setOpen(true); setAuto(!!savedName()); }
    return () => window.removeEventListener(JOIN, onJoin);
  }, []);

  const go = () => {
    if (needName) { if (!name.trim()) return; setName(name); }
    void join(code);
  };
  useEffect(() => {
    if (auto && linuxReady && phase === "idle") { setAuto(false); void join(code); }
  }, [auto, linuxReady, phase, code]);
  // Joined: the dialog's work is done.
  useEffect(() => { if (phase === "live" && open) setOpen(false); }, [phase, open]);

  const busy = phase === "joining";
  const valid = !!parseCodeInput(code);
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) setOpen(o); }}>
      <DialogContent size="sm" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>Join a session</DialogTitle>
          <DialogDescription>Enter the code someone shared with you.</DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-4">
          {busy ? <Steps /> : (
            <>
              {needName && (
                <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">
                  Your name
                  <Input {...NO_AUTOFILL} value={name} maxLength={40} onChange={(e) => setNameDraft(e.target.value)} placeholder="What others see" className="h-9 text-[13px] text-foreground" />
                </label>
              )}
              <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">
                Session code
                <Input
                  {...NO_AUTOFILL}
                  autoFocus={!needName}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && valid && linuxReady) go(); }}
                  placeholder="kite-482-lamp-river"
                  spellCheck={false}
                  className="h-12 font-mono text-[18px] tracking-wide text-foreground"
                />
              </label>
              {error && <p className="text-xs text-destructive">{error}</p>}
            </>
          )}
        </DialogBody>
        {!busy && (
          <DialogFooter>
            <Button className="h-9 w-full" onClick={go} disabled={!valid || !linuxReady || (needName && !name.trim())}>
              {linuxReady ? "Join" : <><Loader2 className="size-3.5 animate-spin" /> Linux is starting</>}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** The three things joining may be doing, and the one failure people can act on. */
function Steps() {
  const join = useCollab((s) => s.join);
  const owner = useCollab((s) => s.owner?.name);
  const relayed = useCollab((s) => s.relayed);
  const code = useCollab((s) => s.code);
  const connected = !!join?.link && join.link !== "connecting";
  const copied = join?.copied;
  return (
    <div className="flex flex-col gap-3.5">
      <span className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">Joining {code}</span>
      <Step done={connected} active={!connected}>
        {connected ? "Connected" : "Looking for the session"}
        {connected && <span className="text-xs text-muted-foreground">{join!.link === "relay" ? "through a relay · encrypted" : "directly · encrypted"}</span>}
      </Step>
      <Step done={!!join?.found} active={connected && !join?.found}>{join?.found ? `Found ${owner}'s session` : "Waiting for the project"}</Step>
      <Step done={!!copied && copied[0] === copied[1]} active={!!join?.found}>
        Copying the project
        {copied && <span className="font-mono text-xs text-muted-foreground">{copied[0]} of {copied[1]} files</span>}
      </Step>
      {relayed && join?.link !== "direct" && (
        <div className="mt-1 flex flex-col gap-1 rounded-lg border border-warn/30 bg-warn/8 px-3.5 py-3 text-[13px]">
          <span className="font-medium">This network blocks a direct link</span>
          <span className="leading-relaxed text-muted-foreground">Connecting through a relay instead. Still encrypted; it may feel a little slower.</span>
        </div>
      )}
    </div>
  );
}

function Step({ done, active, children }: { done: boolean; active: boolean; children: React.ReactNode }) {
  return (
    <div className={cn("flex items-center gap-2.5 text-[13px]", !done && !active && "text-muted-foreground")}>
      {done ? <Check className="size-4 shrink-0 text-ok" /> : active ? <Loader2 className="size-4 shrink-0 animate-spin text-agent" /> : <span className="mx-[3px] size-2.5 shrink-0 rounded-full border-2" />}
      <span className="flex min-w-0 flex-1 items-center justify-between gap-2">{children}</span>
    </div>
  );
}

/** A joiner leaving, or the session ending under them: keep a copy as their own, or close it. */
export function LeaveDialog() {
  const [asked, setAsked] = useState(false);
  const [working, setWorking] = useState<"keep" | "close" | null>(null);
  const ended = useCollab((s) => s.ended);
  const role = useCollab((s) => s.role);
  const owner = useCollab((s) => s.owner?.name ?? "The owner");
  useEffect(() => {
    const onLeave = () => setAsked(true);
    window.addEventListener(LEAVE, onLeave);
    return () => window.removeEventListener(LEAVE, onLeave);
  }, []);
  const open = role === "guest" && (asked || !!ended);
  const go = async (keep: boolean) => {
    setWorking(keep ? "keep" : "close");
    try { await leave(keep); } finally { setWorking(null); setAsked(false); }
  };
  const title = ended === "stopped" ? `${owner} stopped sharing` : ended === "left" ? `${owner} left the session` : `Leave ${owner}'s project?`;
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !ended && !working) setAsked(false); }}>
      <DialogContent size="sm" showCloseButton={!ended && !working}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Keep a copy to carry on with it as your own project.</DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2">
          <Button variant="outline" className="h-9" disabled={!!working} onClick={() => void go(false)}>
            {working === "close" && <Loader2 className="size-3.5 animate-spin" />}{ended ? "Close it" : "Leave"}
          </Button>
          <Button className="h-9" disabled={!!working} onClick={() => void go(true)}>
            {working === "keep" && <Loader2 className="size-3.5 animate-spin" />}Keep a copy
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
