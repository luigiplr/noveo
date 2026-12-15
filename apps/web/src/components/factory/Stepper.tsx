// Steps shown one at a time, for any dialog or page: a progress bar with the step's name, its
// content, and Back with the step's own action. The caller owns which step is showing, so a
// step can move on by itself (a sign-in that finished, a connection that came up). In a dialog,
// pass Body={DialogBody} and Nav={DialogFooter} so the steps scroll and the buttons sit in the footer.
// layout "rail" is for a wide dialog: the steps listed down the left, each step's picture across
// the top of the right, and Back with the action pinned to the bottom at one height, so moving
// between steps doesn't resize it. On a narrow screen it falls back to the bar. A rail's `picture`
// stays across every step (one scene that changes with them); a step's own picture replaces it.
import ArrowLeft from "lucide-react/icons/arrow-left";
import Check from "lucide-react/icons/check";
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
  /** Its name in the rail, when the title is too long or changes. */
  label?: string;
  /** Shown across the top of the step in the rail layout. */
  picture?: React.ReactNode;
};

type Wrapper = React.ElementType<{ className?: string; children?: React.ReactNode }>;
type Props = { steps: Step[]; at: number; onAt: (i: number) => void; onCancel?: () => void; className?: string };

function Buttons({ steps, i, onAt, onCancel }: { steps: Step[]; i: number; onAt: (i: number) => void; onCancel?: () => void }) {
  const step = steps[i]!;
  return (
    <>
      {i > 0 && !step.noBack ? (
        <Button variant="ghost" size="sm" className="h-8 gap-1.5" onClick={() => onAt(i - 1)}><ArrowLeft className="size-3.5" /> Back</Button>
      ) : onCancel ? (
        <Button variant="ghost" size="sm" className="h-8" onClick={onCancel}>Cancel</Button>
      ) : <span />}
      {step.action && <Button size="sm" className="h-8 gap-1.5" disabled={step.action.disabled} onClick={step.action.onClick}>{step.action.label}</Button>}
    </>
  );
}

function Bar({ steps, i }: { steps: Step[]; i: number }) {
  return (
    <div className="flex gap-1" aria-hidden>
      {steps.map((s, k) => <span key={s.id} className={cn("h-1 flex-1 rounded-full transition-colors duration-300", k <= i ? "bg-foreground/70" : "bg-muted")} />)}
    </div>
  );
}

export function Stepper({ layout = "bar", heading, picture, Body = "div", Nav = "div", ...props }: Props & {
  layout?: "bar" | "rail";
  /** Over the rail's step list. */
  heading?: React.ReactNode;
  /** The rail's picture across the top of every step (one that changes with them, not remade per step). */
  picture?: React.ReactNode;
  /** Where the progress and the step go, and where its buttons go (a dialog's body and footer). */
  Body?: Wrapper; Nav?: Wrapper;
}) {
  return layout === "rail" ? <Rail heading={heading} picture={picture} {...props} /> : <Stacked Body={Body} Nav={Nav} {...props} />;
}

function Rail({ steps, at, onAt, onCancel, className, heading, picture }: Props & { heading?: React.ReactNode; picture?: React.ReactNode }) {
  const i = Math.min(Math.max(0, at), steps.length - 1);
  const step = steps[i]!;
  return (
    <div className={cn("grid min-h-0 grid-rows-[minmax(0,1fr)] sm:h-[min(36rem,calc(100dvh-2rem))] sm:grid-cols-[13.5rem_minmax(0,1fr)]", className)}>
      <nav aria-label="Steps" className="hidden flex-col gap-6 border-r bg-surface/60 p-5 sm:flex">
        {heading}
        <ol className="space-y-1">
          {steps.map((s, k) => {
            const done = k < i, here = k === i;
            return (
              <li key={s.id}>
                <button
                  type="button" disabled={!done || step.noBack} onClick={() => onAt(k)} aria-current={here ? "step" : undefined}
                  className={cn("flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-ui transition-colors disabled:cursor-default", here ? "bg-background font-medium text-foreground shadow-xs" : done ? "text-foreground/80 enabled:hover:bg-background/60" : "text-muted-foreground")}
                >
                  <span className={cn("grid size-5 shrink-0 place-items-center rounded-full border text-2xs tabular-nums transition-colors duration-300", done ? "border-ok/40 bg-ok/15 text-ok" : here ? "border-foreground bg-foreground text-background" : "border-border")}>
                    {done ? <Check className="size-3" /> : k + 1}
                  </span>
                  <span className="truncate">{s.label ?? s.title}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
      <div className="flex min-h-0 min-w-0 flex-col">
        {picture && !step.picture && <div aria-hidden className="relative h-40 shrink-0 overflow-hidden border-b bg-surface/40 sm:h-48">{picture}</div>}
        <div key={step.id} className="min-h-0 flex-1 overflow-y-auto animate-in fade-in duration-300">
          {step.picture && <div aria-hidden className="relative h-40 overflow-hidden border-b bg-surface/40 sm:h-48">{step.picture}</div>}
          <div className="space-y-3 px-6 py-5">
            <div className="space-y-2 sm:hidden">
              <Bar steps={steps} i={i} />
              <p className="text-2xs font-medium text-muted-foreground">Step {i + 1} of {steps.length}</p>
            </div>
            <h3 className="text-heading font-medium tracking-tight" aria-live="polite">{step.title}</h3>
            <div className="min-w-0 animate-in fade-in slide-in-from-bottom-1 duration-300">{step.content}</div>
          </div>
        </div>
        <div className="flex shrink-0 items-center justify-between gap-2 border-t px-5 py-3"><Buttons steps={steps} i={i} onAt={onAt} onCancel={onCancel} /></div>
      </div>
    </div>
  );
}

function Stacked({ steps, at, onAt, onCancel, className, Body, Nav }: Props & { Body: Wrapper; Nav: Wrapper }) {
  const i = Math.min(Math.max(0, at), steps.length - 1);
  const step = steps[i]!;
  return (
    <>
      <Body className={cn("min-w-0 space-y-4", className)}>
        <div className="space-y-2">
          <Bar steps={steps} i={i} />
          <p className="text-2xs font-medium text-muted-foreground" aria-live="polite">Step {i + 1} of {steps.length}</p>
          <h3 className="text-title font-medium tracking-tight">{step.title}</h3>
        </div>
        <div key={step.id} className="min-w-0 animate-in fade-in slide-in-from-right-2 duration-200">{step.content}</div>
      </Body>
      <Nav className={cn("flex flex-row items-center justify-between gap-2 sm:justify-between", Nav === "div" && "pt-1")}>
        <Buttons steps={steps} i={i} onAt={onAt} onCancel={onCancel} />
      </Nav>
    </>
  );
}
