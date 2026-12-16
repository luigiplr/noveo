// The share sheet, opened from the top bar's Share button (People.tsx): a dialog, or a bottom
// sheet on a phone (components/ui/dialog.tsx). On top, the session as a picture (shareScene.ts):
// you in the middle and the people here around you, linked the way their browsers really are.
// Before sharing: your name the first time, and Start. While live: the code, the link, who is
// here, the shared AI, and the way out.
import { useEffect, useRef, useState } from "react";
import Check from "lucide-react/icons/check";
import Copy from "lucide-react/icons/copy";
import Lock from "lucide-react/icons/lock";
import MousePointer2 from "lucide-react/icons/mouse-pointer-2";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogMedia, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input, NO_AUTOFILL } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { StatusDot } from "@/components/ui/status-dot";
import { Switch } from "@/components/ui/switch";
import { setupOf } from "@/components/factory/chat/setupCheck";
import { useFactory } from "@/ui/factory";
import { useTheme } from "@/ui/theme";
import { cn } from "@/ui/utils";
import { colorFor } from "@/collab/identity";
import {
  inviteLink, setName, shareAi, sharesAi, startSharing, stopSharing, useCollab,
} from "@/collab/session";
import { openLeave } from "./joinEvents";
import { Avatar } from "./Avatar";
import { PhonePair } from "./PhonePair";
import type { ShareScene, ShareView } from "./shareScene";

export function ShareSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const live = useCollab((s) => s.phase === "live");
  const saved = useCollab((s) => s.name);
  // The name being typed before the first share, so your seat in the picture follows it.
  const [draft, setDraft] = useState<string | null>(null);
  const name = draft ?? saved ?? "";
  const close = (o: boolean) => { onOpenChange(o); if (!o) setDraft(null); };
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent data-ph-mask size="md">
        <DialogMedia className="h-48 sm:h-52"><SharePicture name={name} /></DialogMedia>
        {live ? <LivePanel onDone={() => close(false)} /> : <StartPanel name={name} onName={setDraft} />}
      </DialogContent>
    </Dialog>
  );
}

/** Before sharing: what it does, your name the first time, and Start. */
function StartPanel({ name, onName }: { name: string; onName: (n: string) => void }) {
  const phase = useCollab((s) => s.phase);
  const error = useCollab((s) => s.error);
  const needName = !useCollab((s) => s.name);
  const go = () => {
    if (needName) { if (!name.trim()) return; setName(name); }
    void startSharing();
  };
  return (
    <>
      <DialogHeader>
        <DialogTitle>Work on this together</DialogTitle>
        <DialogDescription>People join with a code and edit with you live. Each person's own tab runs the app.</DialogDescription>
      </DialogHeader>
      <DialogBody>
        {needName && (
          <Field>
            <FieldLabel htmlFor="share-name">Your name</FieldLabel>
            <Input {...NO_AUTOFILL} id="share-name" autoFocus value={name} maxLength={40} onChange={(e) => onName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} placeholder="What others see" />
          </Field>
        )}
        {error && <p className="text-xs text-destructive">{error}</p>}
        <Private />
      </DialogBody>
      <DialogFooter>
        <Button onClick={go} disabled={phase === "starting" || (needName && !name.trim())}>
          {phase === "starting" ? <><Spinner /> Starting</> : "Start sharing"}
        </Button>
      </DialogFooter>
    </>
  );
}

/** While live: the code, the link, who is here, the shared AI, and the way out. */
function LivePanel({ onDone }: { onDone: () => void }) {
  const code = useCollab((s) => s.code) ?? "";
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
    <>
      <DialogHeader>
        <DialogTitle>{role === "owner" ? "Work on this together" : `${ownerName}'s project`}</DialogTitle>
        <DialogDescription className="sr-only">Anyone with the code joins this project live.</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <div className="flex flex-col gap-1">
          <span className="flex items-center gap-1.5 text-xs font-medium text-ok"><StatusDot tone="ok" /> Live</span>
          <span className="font-mono text-[26px] leading-tight font-medium tracking-wide break-all select-all">{code}</span>
          <span className="text-xs text-muted-foreground">They enter it under Join at {location.host}/app</span>
        </div>
        <div className="flex gap-2">
          <Input readOnly value={link.replace(/^https?:\/\//, "")} aria-label="Invite link" onFocus={(e) => e.currentTarget.select()} className="h-9 min-w-0 flex-1 font-mono text-xs" />
          <Button variant="outline" onClick={copy} className="h-9 gap-1.5 px-3">
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? "Copied" : "Copy link"}
          </Button>
        </div>
        <PhonePair />
        <div className="flex flex-col gap-2.5">
          <span className="text-2xs font-medium tracking-wider text-muted-foreground uppercase">Here now</span>
          {peers.map((p) => (
            <div key={p.id} className="flex items-center gap-2.5 text-ui">
              <Avatar name={p.name} color={p.color} size={26} className="shadow-none" />
              <span className="min-w-0 flex-1 truncate">{p.self ? "You" : p.name}</span>
              <span className={cn("text-xs", p.link === "direct" ? "text-ok" : "text-muted-foreground")}>
                {p.owner ? "Started it" : p.self ? "" : p.link === "direct" ? "Direct" : p.link === "relay" ? "Through a relay" : "Connecting"}
              </span>
            </div>
          ))}
          {peers.length < 2 && <span className="text-xs text-muted-foreground">Nobody yet. Send them the code or the link.</span>}
        </div>
        {role === "owner" && hasAi && (
          <div className="flex items-start gap-3 rounded-lg border px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <label htmlFor="share-ai" className="text-ui font-medium">Share my AI with everyone</label>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Turns from others use your AI and count toward your usage.</p>
            </div>
            <Switch id="share-ai" checked={sharing} onCheckedChange={(on) => { setSharing(on); shareAi(on); }} className="mt-0.5" />
          </div>
        )}
        <Private />
      </DialogBody>
      <DialogFooter className="sm:justify-between">
        {role === "owner" ? (
          <Button type="button" variant="ghost" onClick={() => { onDone(); void stopSharing(); }} className="text-destructive hover:text-destructive">Stop sharing</Button>
        ) : (
          <Button type="button" variant="ghost" onClick={() => { onDone(); openLeave(); }} className="text-destructive hover:text-destructive">Leave</Button>
        )}
        <Button variant="outline" onClick={onDone}>Done</Button>
      </DialogFooter>
    </>
  );
}

function Private() {
  return (
    <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
      <Lock className="mt-0.5 size-3.5 shrink-0" />
      End-to-end encrypted, browser to browser. Your model keys stay in your browser.
    </p>
  );
}

/**
 * The session as a picture, following the real one: everyone here (but you) and how their
 * browser is linked to yours. Without WebGL (or before three loads), your seat as a plain mark;
 * with reduced motion, a still frame of where things are.
 */
function SharePicture({ name }: { name: string }) {
  const box = useRef<HTMLDivElement>(null);
  const scene = useRef<ShareScene | null>(null);
  const live = useCollab((s) => s.phase === "live");
  // A string, so the effect below runs only when what the picture shows changes.
  const others = useCollab((s) => JSON.stringify(s.peers.filter((p) => !p.self).map((p) => ({ id: p.id, color: p.color, link: p.link }))));
  const me = colorFor(name.trim() || "Guest");
  const latest = useRef<ShareView>({ me, live, peers: [] });
  const { resolved } = useTheme();
  useEffect(() => {
    latest.current = { me, live, peers: JSON.parse(others) as ShareView["peers"] };
    scene.current?.update(latest.current);
  }, [me, live, others]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let gone = false;
    void import("./shareScene").then(({ createShareScene }) => {
      if (gone || !el.isConnected) return;
      const fg = getComputedStyle(document.documentElement).getPropertyValue("--foreground").trim();
      try {
        scene.current = createShareScene(el, { still: matchMedia("(prefers-reduced-motion: reduce)").matches, dark: resolved === "dark", fg, view: latest.current });
        el.dataset.gl = "1";
      } catch (e) { console.warn("[share] no picture without WebGL", e); }
    });
    return () => { gone = true; scene.current?.dispose(); scene.current = null; delete el.dataset.gl; };
  }, [resolved]);
  return (
    <div ref={box} className="group/share absolute inset-0">
      {/* Until the scene draws (and without WebGL): your cursor on the project's window. */}
      <div className="pointer-events-none absolute inset-0 grid place-items-center group-data-[gl]/share:hidden">
        <span className="relative grid h-[58%] w-[min(50%,300px)] place-items-center rounded-md border border-dashed border-muted-foreground/30">
          <MousePointer2 className="size-6" style={{ color: me, fill: me }} />
        </span>
      </div>
    </div>
  );
}
