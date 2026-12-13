// A copy-code sign-in (Anthropic), as three steps in one dialog: open the provider in a new tab
// (that click opens it, so the browser lets it), sign in there and copy the code it shows,
// paste it here. OAuthAccount runs the flow; this only shows it.
import { Check, ExternalLink, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/ui/utils";

export function PasteSignInDialog({ label, opened, url, placeholder, value, onValue, onOpen, onFinish, onCancel, finishing, failure }: {
  label: string;
  /** The tab has been opened (the flow is waiting for the code). */
  opened: boolean;
  /** The sign-in page, to open again. */
  url?: string;
  placeholder?: string;
  value: string;
  onValue: (v: string) => void;
  onOpen: () => void;
  onFinish: () => void;
  onCancel: () => void;
  finishing: boolean;
  failure?: string | null;
}) {
  const step = !opened ? 1 : 3;
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onCancel(); }}>
      <DialogContent overlayClassName="z-[70]" className="z-[80] grid-cols-[minmax(0,1fr)] gap-5 sm:max-w-md" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="text-[16px]">Connect {label}</DialogTitle>
          <DialogDescription className="text-[13px]">{label} gives you a code to bring back here.</DialogDescription>
        </DialogHeader>

        <ol className="space-y-4">
          <Step n={1} done={opened} current={step === 1} title={`Open ${label} in a new tab`}>
            {opened ? (
              url && <a href={url} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-xs text-muted-foreground underline decoration-border underline-offset-2 hover:text-foreground">Open it again <ExternalLink className="size-3" /></a>
            ) : (
              <Button size="sm" className="h-8 gap-1.5" onClick={onOpen}>Open {label} <ExternalLink className="size-3.5" /></Button>
            )}
          </Step>
          <Step n={2} done={false} current={opened} title="Sign in and copy the code it shows" />
          <Step n={3} done={false} current={opened} title="Paste it here">
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (opened && value.trim()) onFinish(); }}>
              <Input
                value={value} onChange={(e) => onValue(e.target.value)} placeholder={placeholder ?? "Paste the code"} spellCheck={false} autoComplete="off"
                autoFocus={opened} disabled={!opened || finishing} aria-label={`${label} code`} className="h-8 min-w-0 flex-1 font-mono text-[12px]"
              />
              <Button size="sm" className="h-8" disabled={!opened || !value.trim() || finishing}>
                {finishing && <Loader2 className="size-3.5 animate-spin" />} Connect
              </Button>
            </form>
            {failure && <p className="text-xs text-destructive">{failure}</p>}
          </Step>
        </ol>

        <DialogFooter>
          <Button variant="ghost" onClick={onCancel}>Cancel</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Step({ n, done, current, title, children }: { n: number; done: boolean; current: boolean; title: string; children?: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className={cn(
        "grid size-6 shrink-0 place-items-center rounded-full border text-[11px] font-medium transition-colors",
        done ? "border-ok/40 bg-ok/15 text-ok" : current ? "border-foreground/40 text-foreground" : "text-muted-foreground",
      )}>
        {done ? <Check className="size-3" /> : n}
      </span>
      <div className="min-w-0 flex-1 space-y-2 pt-0.5">
        <p className={cn("text-[13px]", done || current ? "text-foreground" : "text-muted-foreground")}>{title}</p>
        {children}
      </div>
    </li>
  );
}
