// A plan turn's reply as a card: its title and approach, its steps as checkboxes (all on, each
// editable in place; Enter adds a step, Backspace on an empty one removes it), and its questions
// with a field for each answer. It fills in while the plan streams. "Build it" sends the steps
// still checked, with the answers, as a normal turn (the mode goes back to Build); "Revise" puts
// the cursor in the composer in Plan mode to ask for another plan.
// The card's edits and whether it was built are kept with its reply (savePlanCard), so a
// reload shows it as it was left: a built plan says "Built" and its controls stay off.
import { useEffect, useId, useMemo, useRef, useState, type FC, type KeyboardEvent } from "react";
import type { DataMessagePartProps } from "@assistant-ui/react";
import { Check, Hammer, ListChecks, PencilLine, Plus, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { savePlanCard, send, useFactory, type ChatItem } from "@/ui/factory";
import { setChatMode } from "@/ui/planMode";
import { buildPrompt, keptSteps, parsePlan, planCard, type PlanCardState } from "@/plan";
import type { PlanData } from "./runtime";

/** Typing in a step or an answer saves once it pauses for this long; a check or a build saves at once. */
const SAVE_MS = 400;

const lastReply = (chat: ChatItem[]) => {
  for (let i = chat.length - 1; i >= 0; i--) if (chat[i].kind === "agent") return chat[i].id;
  return null;
};

export const PlanCard: FC<DataMessagePartProps<PlanData>> = ({ data }) => {
  const plan = useMemo(() => parsePlan(data.text), [data.text]);
  // Until it's edited, the card follows the reply (which may still be streaming).
  const [edited, setEdited] = useState<PlanCardState | null>(null);
  const card = edited ?? planCard(plan, data.card);
  // The build this card started is still running (after a reload it is simply built).
  const [building, setBuilding] = useState(false);
  const busy = useFactory((s) => s.busy);
  // The plan is still being written: the turn runs and this is its latest reply.
  const drafting = useFactory((s) => s.busy && !data.card && lastReply(s.chat) === data.id);
  const ids = useId();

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
    setEdited(next);
    pending.current = next;
    clearTimeout(timer.current);
    if (now) flush();
    else timer.current = setTimeout(flush, SAVE_MS);
  };

  // Where the cursor goes after a step is added or removed.
  const fields = useRef<(HTMLTextAreaElement | null)[]>([]);
  const [focusAt, setFocusAt] = useState<number | null>(null);
  useEffect(() => {
    if (focusAt === null) return;
    const el = fields.current[focusAt];
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
    setFocusAt(null);
  }, [focusAt]);

  if (!plan) return null;
  const { steps, built = false } = card;
  const answers = card.answers ?? [];
  const kept = keptSteps(card);
  const locked = built || drafting;
  const setSteps = (next: PlanCardState["steps"], now: boolean) => update({ ...card, steps: next }, now);
  const patch = (i: number, p: Partial<PlanCardState["steps"][number]>, now: boolean) =>
    setSteps(steps.map((s, j) => (j === i ? { ...s, ...p } : s)), now);
  const insert = (at: number) => { setSteps([...steps.slice(0, at), { text: "", on: true }, ...steps.slice(at)], true); setFocusAt(at); };
  const remove = (i: number) => { setSteps(steps.filter((_, j) => j !== i), true); setFocusAt(Math.max(0, i - 1)); };
  const answer = (i: number, text: string) => {
    const next = plan.questions.map((_, j) => (j === i ? text : answers[j] ?? ""));
    update({ ...card, answers: next }, false);
  };
  const onStepKey = (i: number) => (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") { e.preventDefault(); insert(i + 1); }
    else if (e.key === "Backspace" && !steps[i].text && steps.length > 1) { e.preventDefault(); remove(i); }
  };

  const build = () => {
    setChatMode("build");
    const was = card;
    update({ ...card, built: true }, true);
    setBuilding(true);
    void send(buildPrompt(kept, plan.questions, answers)).then((why) => {
      setBuilding(false);
      if (why) update({ ...was, built: false }, true);
    });
  };
  const revise = () => {
    setChatMode("plan");
    document.querySelector<HTMLTextAreaElement>(".chat-input")?.focus();
  };

  return (
    <div className="overflow-hidden rounded-xl border bg-card text-card-foreground shadow-xs">
      <div className="flex items-start gap-3 px-4 pt-3.5 pb-2.5">
        <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <ListChecks className="size-3.5" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm leading-7 font-medium tracking-tight">{plan.title}</h3>
          {plan.summary && <p className="text-ui leading-5 text-muted-foreground">{plan.summary}</p>}
        </div>
        {built && !building && <Badge variant="ok" className="mt-1 shrink-0"><Check /> Built</Badge>}
      </div>

      <ul className="flex flex-col px-2 pb-2">
        {steps.map((s, i) => (
          <li key={i} className="group flex items-start gap-3 rounded-lg px-2 py-1 focus-within:bg-accent/50 hover:bg-accent/40">
            <Checkbox className="mt-[5px]" checked={s.on} onCheckedChange={(v) => patch(i, { on: v === true }, true)} aria-label={`Step ${i + 1}`} disabled={locked} />
            {/* A textarea that grows with its text: the hidden copy sizes the grid cell both share.
                field-sizing would do this alone, but not every browser Noveo runs in has it yet. */}
            <div data-off={!s.on} className="grid min-w-0 flex-1 text-ui leading-6 data-[off=true]:text-muted-foreground data-[off=true]:line-through [&>*]:[grid-area:1/1]">
              <span aria-hidden className="invisible whitespace-pre-wrap break-words">{s.text} </span>
              <textarea
                ref={(el) => { fields.current[i] = el; }}
                rows={1}
                value={s.text}
                onChange={(e) => patch(i, { text: e.target.value.replace(/\n/g, " ") }, false)}
                onKeyDown={onStepKey(i)}
                onBlur={flush}
                readOnly={locked}
                placeholder="Describe a step"
                aria-label={`Step ${i + 1} text`}
                className="resize-none overflow-hidden break-words bg-transparent outline-none placeholder:text-muted-foreground/60"
              />
            </div>
            {!locked && (
              <Button
                variant="ghost"
                size="icon"
                className="size-6 shrink-0 rounded-md text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
                onClick={() => remove(i)}
                disabled={steps.length < 2}
                aria-label={`Remove step ${i + 1}`}
              >
                <X className="size-3.5" />
              </Button>
            )}
          </li>
        ))}
        {!locked && (
          <li>
            <Button variant="ghost" size="sm" className="h-7 gap-1.5 rounded-lg px-2 text-xs text-muted-foreground" onClick={() => insert(steps.length)}>
              <Plus className="size-3.5" /> Add step
            </Button>
          </li>
        )}
      </ul>

      {plan.questions.length > 0 && (
        <div className="flex flex-col gap-3 border-t px-4 py-3">
          <div className="text-2xs font-medium text-muted-foreground">Questions</div>
          {plan.questions.map((q, i) => (
            <div key={i} className="flex flex-col gap-1.5">
              <label htmlFor={`${ids}-q${i}`} className="text-ui leading-5">{q}</label>
              <Input
                id={`${ids}-q${i}`}
                value={answers[i] ?? ""}
                onChange={(e) => answer(i, e.target.value)}
                onBlur={flush}
                disabled={locked}
                placeholder="Your answer"
                className="h-8 text-ui"
              />
            </div>
          ))}
        </div>
      )}

      {drafting ? (
        <div className="flex h-11 items-center gap-2 border-t px-4 text-xs text-muted-foreground">
          <Spinner /> Writing the plan
        </div>
      ) : (!built || building) && (
        <div className="flex items-center gap-2 border-t px-3 py-2">
          <Button size="sm" className="h-7 gap-1.5 rounded-lg px-2.5 text-xs" onClick={build} disabled={busy || built || !kept.length}>
            {building ? <Spinner /> : <Hammer className="size-3.5" />} {building ? "Building" : "Build it"}
          </Button>
          <Button size="sm" variant="ghost" className="h-7 gap-1.5 rounded-lg px-2.5 text-xs" onClick={revise} disabled={built}>
            <PencilLine className="size-3.5" /> Revise
          </Button>
          <span className="ml-auto text-2xs text-muted-foreground tabular-nums">
            {kept.length === steps.length ? "" : `${kept.length} of `}{steps.length} {steps.length === 1 ? "step" : "steps"}
          </span>
        </div>
      )}
    </div>
  );
};
