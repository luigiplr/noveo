// Steps shown one at a time, for any dialog or page: a progress bar with the step's name, its
// content, and Back with the step's own action. The caller owns which step is showing, so a
// step can move on by itself (a sign-in that finished, a connection that came up).
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/ui/utils";

export type Step = {
  id: string;
  /** A few words, shown over the content. */
  title: string;
  content: React.ReactNode;
  /** The step's button; without one the step moves on by itself (or is the last). */
  action?: { label: React.ReactNode; onClick: () => void; disabled?: boolean };
  /** No way back from here (a request already sent). */
  noBack?: boolean;
};

export function Stepper({ steps, at, onAt, onCancel, className }: { steps: Step[]; at: number; onAt: (i: number) => void; onCancel?: () => void; className?: string }) {
  const i = Math.min(Math.max(0, at), steps.length - 1);
  const step = steps[i];
  return (
    <div className={cn("min-w-0 space-y-4", className)}>
      <div className="space-y-2">
        <div className="flex gap-1" aria-hidden>
          {steps.map((s, k) => (
            <span key={s.id} className={cn("h-1 flex-1 rounded-full transition-colors duration-300", k <= i ? "bg-foreground/70" : "bg-muted")} />
          ))}
        </div>
        <p className="text-[11px] font-medium text-muted-foreground" aria-live="polite">Step {i + 1} of {steps.length}</p>
        <h3 className="text-[15px] font-medium tracking-tight">{step.title}</h3>
      </div>

      <div key={step.id} className="min-w-0 animate-in fade-in slide-in-from-right-2 duration-200">{step.content}</div>

      <div className="flex items-center justify-between gap-2 pt-1">
        {i > 0 && !step.noBack ? (
          <Button variant="ghost" size="sm" className="h-8 gap-1.5" onClick={() => onAt(i - 1)}><ArrowLeft className="size-3.5" /> Back</Button>
        ) : onCancel ? (
          <Button variant="ghost" size="sm" className="h-8" onClick={onCancel}>Cancel</Button>
        ) : <span />}
        {step.action && <Button size="sm" className="h-8 gap-1.5" disabled={step.action.disabled} onClick={step.action.onClick}>{step.action.label}</Button>}
      </div>
    </div>
  );
}
