// A plan turn's reply as a card: its steps as checkboxes, all on, each editable in place.
// "Build it" sends the steps still checked as a normal turn (plan mode goes off);
// "Revise" puts the cursor in the composer, plan mode still on, to ask for another plan.
// The card's edits and whether it was built are kept with its reply (savePlanCard), so a
// reload shows it as it was left: a built plan says "Built" and its controls stay off.
import { useEffect, useMemo, useRef, useState, type FC } from "react";
import type { DataMessagePartProps } from "@assistant-ui/react";
import { Hammer, ListChecks, PencilLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { savePlanCard, send, useFactory } from "@/ui/factory";
import { setPlanMode, usePlanMode } from "@/ui/planMode";
import { Toggle } from "@/components/ui/toggle";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { buildPrompt, keptSteps, parsePlan, planCard, type PlanCardState } from "@/plan";
import type { PlanData } from "./runtime";

/** Typing in a step saves once it pauses for this long; a check or a build saves at once. */
const SAVE_MS = 400;

export const PlanCard: FC<DataMessagePartProps<PlanData>> = ({ data }) => {
  const plan = useMemo(() => parsePlan(data.text), [data.text]);
  const [card, setCard] = useState(() => planCard(plan, data.card));
  // The build this card started is still running (after a reload it is simply built).
  const [building, setBuilding] = useState(false);
  const busy = useFactory((s) => s.busy);

  // Saving: a pending edit goes when typing pauses, and on unmount.
  const pending = useRef<PlanCardState | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const flush = () => {
    clearTimeout(timer.current);
    if (pending.current) savePlanCard(data.id, pending.current);
    pending.current = null;
  };
  useEffect(() => flush, []);
  const update = (next: PlanCardState, now: boolean) => {
    setCard(next);
    pending.current = next;
    clearTimeout(timer.current);
    if (now) flush();
    else timer.current = setTimeout(flush, SAVE_MS);
  };

  if (!plan) return null;
  const { steps, built = false } = card;
  const kept = keptSteps(card);
  const patch = (i: number, p: Partial<PlanCardState["steps"][number]>, now: boolean) =>
    update({ ...card, steps: steps.map((s, j) => (j === i ? { ...s, ...p } : s)) }, now);

  const build = () => {
    setPlanMode(false);
    const was = card;
    update({ ...card, built: true }, true);
    setBuilding(true);
    void send(buildPrompt(kept)).then((why) => {
      setBuilding(false);
      if (why) update({ ...was, built: false }, true);
    });
  };
  const revise = () => document.querySelector<HTMLTextAreaElement>(".chat-input")?.focus();

  return (
    <div className="rounded-xl border bg-card text-card-foreground shadow-xs">
      <div className="flex items-center gap-2 border-b px-4 py-2.5">
        <ListChecks className="size-4 text-muted-foreground" />
        <h3 className="min-w-0 truncate text-[13.5px] font-medium">{plan.title}</h3>
      </div>
      <ul className="flex flex-col gap-0.5 px-2.5 py-2">
        {steps.map((s, i) => (
          <li key={i} className="flex items-center gap-2.5 rounded-md px-1.5 py-1 focus-within:bg-accent/50 hover:bg-accent/40">
            <Checkbox checked={s.on} onCheckedChange={(v) => patch(i, { on: v === true }, true)} aria-label={`Step ${i + 1}`} disabled={built} />
            <input
              value={s.text}
              onChange={(e) => patch(i, { text: e.target.value }, false)}
              onBlur={flush}
              disabled={built}
              aria-label={`Step ${i + 1} text`}
              className="min-w-0 flex-1 bg-transparent text-[13.5px] leading-6 outline-none data-[off=true]:text-muted-foreground data-[off=true]:line-through disabled:opacity-100"
              data-off={!s.on}
            />
          </li>
        ))}
      </ul>
      {plan.questions.length > 0 && (
        <div className="border-t px-4 py-2.5">
          <div className="mb-1 text-[12px] font-medium text-muted-foreground">Questions</div>
          <ul className="flex list-disc flex-col gap-0.5 pl-4 text-[13px] leading-6">
            {plan.questions.map((q, i) => <li key={i}>{q}</li>)}
          </ul>
        </div>
      )}
      <div className="flex items-center gap-2 border-t px-3 py-2">
        <Button size="sm" className="h-7 gap-1.5 rounded-lg px-2.5 text-xs" onClick={build} disabled={busy || built || !kept.length}>
          <Hammer className="size-3.5" /> {building ? "Building" : built ? "Built" : "Build it"}
        </Button>
        <Button size="sm" variant="ghost" className="h-7 gap-1.5 rounded-lg px-2.5 text-xs" onClick={revise} disabled={built}>
          <PencilLine className="size-3.5" /> Revise
        </Button>
      </div>
    </div>
  );
};

/** The composer's Plan toggle (next to the model picker); on, it is tinted. Also /plan. */
export function PlanToggle() {
  const on = usePlanMode();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Toggle
          size="sm"
          pressed={on}
          onPressedChange={setPlanMode}
          aria-label="Plan mode"
          className="h-7 min-w-0 gap-1.5 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground data-[state=on]:bg-primary/10 data-[state=on]:text-primary"
        >
          <ListChecks className="size-3.5" /> Plan
        </Toggle>
      </TooltipTrigger>
      <TooltipContent>{on ? "Plans first, changes nothing" : "Plan before building"}</TooltipContent>
    </Tooltip>
  );
}
