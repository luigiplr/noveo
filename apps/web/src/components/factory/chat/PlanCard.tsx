// A plan turn's reply: a compact tile in the chat (title, approach, step count, Build it) that
// opens the whole plan in a dialog. There the steps read as a numbered list; click one to edit
// it (Enter adds a step after it, Backspace on an empty one removes it), skip it from its row,
// and answer the plan's questions. The tile fills in while the plan streams.
// "Build it" sends the steps still kept, with the answers, as a normal turn (the mode goes back
// to Build); "Revise" sends the plan back, as it was left, with what should change, as a
// Plan turn: the new plan comes as a new card and this one says "Revised".
// The card's edits and whether it was built or revised are kept with its reply (savePlanCard),
// so a reload shows it as it was left; a built or revised plan can't be edited.
import { Fragment, useEffect, useEffectEvent, useId, useMemo, useRef, useState, type FC, type KeyboardEvent } from "react";
import type { DataMessagePartProps } from "@assistant-ui/react";
import Check from "lucide-react/icons/check";
import ChevronRight from "lucide-react/icons/chevron-right";
import Hammer from "lucide-react/icons/hammer";
import ListChecks from "lucide-react/icons/list-checks";
import MessageCircleQuestion from "lucide-react/icons/message-circle-question-mark";
import PencilLine from "lucide-react/icons/pencil-line";
import Plus from "lucide-react/icons/plus";
import Undo2 from "lucide-react/icons/undo-2";
import X from "lucide-react/icons/x";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { savePlanCard, send, useFactory, type ChatItem } from "@/ui/factory";
import { setChatMode } from "@/ui/planMode";
import { cn } from "@/ui/utils";
import { buildPrompt, keptSteps, parsePlan, planCard, questionOptions, revisePrompt, type Plan, type PlanCardState } from "@/plan";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { PlanData } from "./runtime";

/** Typing in a step or an answer saves once it pauses for this long; anything else saves at once. */
const SAVE_MS = 400;

const lastReply = (chat: ChatItem[]) => {
  for (let i = chat.length - 1; i >= 0; i--) if (chat[i]!.kind === "agent") return chat[i]!.id;
  return null;
};
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** A step's text with its `code` spans shown as code. */
function Inline({ text }: { text: string }) {
  return (
    <>
      {text.split(/(`[^`\n]+`)/).map((part, i) =>
        /^`[^`]+`$/.test(part)
          ? <code key={i} className="rounded bg-muted px-1 py-px font-mono text-xs">{part.slice(1, -1)}</code>
          : <Fragment key={i}>{part}</Fragment>,
      )}
    </>
  );
}

export const PlanCard: FC<DataMessagePartProps<PlanData>> = ({ data }) => {
  const plan = useMemo(() => parsePlan(data.text), [data.text]);
  // Until it's edited, the card follows the reply (which may still be streaming).
  const [edited, setEdited] = useState<PlanCardState | null>(null);
  const card = edited ?? planCard(plan, data.card);
  const [open, setOpen] = useState(false);
  // The build or revision this card started is still running (after a reload it is simply done).
  const [building, setBuilding] = useState<"build" | "revise" | null>(null);
  const busy = useFactory((s) => s.busy);
  // The plan is still being written: the turn runs and this is its latest reply.
  const drafting = useFactory((s) => s.busy && !data.card && lastReply(s.chat) === data.id);

  // Saving: a pending edit goes when typing pauses, and on unmount.
  const pending = useRef<PlanCardState | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const flush = () => {
    clearTimeout(timer.current);
    if (pending.current) savePlanCard(data.id, pending.current);
    pending.current = null;
  };
  // Only on unmount: as a dependency, flush would run after every render.
  const flushLast = useEffectEvent(flush);
  useEffect(() => () => flushLast(), []);
  const update = (next: PlanCardState, now: boolean) => {
    setEdited(next);
    pending.current = next;
    clearTimeout(timer.current);
    if (now) flush();
    else timer.current = setTimeout(flush, SAVE_MS);
  };

  if (!plan) return null;
  const built = card.built === true;
  const done = built || card.revised === true;
  const kept = keptSteps(card);
  const answers = card.answers ?? [];
  const canBuild = !busy && !done && kept.length > 0;

  // Building or revising closes the card for edits; if the turn can't start, it opens again.
  const finish = (how: "build" | "revise", prompt: string) => {
    setOpen(false);
    setChatMode(how === "build" ? "build" : "plan");
    const was = card;
    update({ ...card, ...(how === "build" ? { built: true } : { revised: true }) }, true);
    setBuilding(how);
    void send(prompt).then((why) => {
      setBuilding(null);
      if (why) update(was, true);
    });
  };
  const build = () => finish("build", buildPrompt(kept, plan.questions, answers));
  const revise = (request: string) => finish("revise", revisePrompt(plan.title, card, plan.questions, request));

  const answeredCount = plan.questions.filter((_, i) => answers[i]?.trim()).length;
  const count = [
    kept.length === card.steps.length ? plural(card.steps.length, "step") : `${kept.length} of ${plural(card.steps.length, "step")}`,
    plan.questions.length ? `${answeredCount} of ${plural(plan.questions.length, "question")} answered` : "",
  ].filter(Boolean).join(" · ");

  return (
    <>
      <div className="flex items-center gap-3 rounded-xl border bg-card p-3 text-card-foreground shadow-xs">
        <button type="button" onClick={() => setOpen(true)} className="group flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <ListChecks className="size-4" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="line-clamp-2 text-ui leading-5 font-medium">{plan.title}</span>
            <span className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
              {drafting && <Spinner className="size-3" />}
              {drafting ? `Writing the plan · ${plural(card.steps.length, "step")}` : count}
            </span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
        </button>
        {building ? (
          <Badge variant="muted" className="shrink-0"><Spinner className="size-3" /> {building === "build" ? "Building" : "Revising"}</Badge>
        ) : built ? (
          <Badge variant="ok" className="shrink-0"><Check /> Built</Badge>
        ) : done ? (
          <Badge variant="muted" className="shrink-0"><PencilLine /> Revised</Badge>
        ) : !drafting && (
          <Button size="sm" className="h-7 shrink-0 gap-1.5 rounded-lg px-2.5 text-xs" onClick={build} disabled={!canBuild}>
            <Hammer className="size-3.5" /> Build it
          </Button>
        )}
      </div>
      <PlanDialog
        open={open}
        onOpenChange={(o) => { if (!o) flush(); setOpen(o); }}
        plan={plan}
        card={card}
        locked={done || drafting}
        drafting={drafting}
        canBuild={canBuild}
        count={count}
        update={update}
        flush={flush}
        build={build}
        revise={revise}
      />
    </>
  );
};

type DialogProps = {
  open: boolean;
  onOpenChange(open: boolean): void;
  plan: Plan;
  card: PlanCardState;
  locked: boolean;
  drafting: boolean;
  canBuild: boolean;
  count: string;
  update(next: PlanCardState, now: boolean): void;
  flush(): void;
  build(): void;
  revise(request: string): void;
};

function PlanDialog({ open, onOpenChange, plan, card, locked, drafting, canBuild, count, update, flush, build, revise }: DialogProps) {
  const { steps } = card;
  const answers = card.answers ?? [];
  const ids = useId();
  const [editing, setEditing] = useState<number | null>(null);
  const [request, setRequest] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  // Revise with nothing typed yet goes to the box (it may be scrolled out of view).
  const sendRevision = () => {
    if (!canBuild) return;
    if (!request.trim()) { box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); box.current?.focus(); return; }
    revise(request);
    setRequest("");
  };
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = field.current;
    if (editing === null || !el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editing]);
  if ((!open || locked) && editing !== null) setEditing(null);

  const setSteps = (next: PlanCardState["steps"], now: boolean) => update({ ...card, steps: next }, now);
  const patch = (i: number, p: Partial<PlanCardState["steps"][number]>, now: boolean) =>
    setSteps(steps.map((s, j) => (j === i ? { ...s, ...p } : s)), now);
  const insert = (at: number) => { setSteps([...steps.slice(0, at), { text: "", on: true }, ...steps.slice(at)], true); setEditing(at); };
  const remove = (i: number, focusPrev: boolean) => { setSteps(steps.filter((_, j) => j !== i), true); setEditing(focusPrev && i > 0 ? i - 1 : null); };
  // Leaving a step: an empty one goes away (unless it's the only one).
  const leave = (i: number) => {
    if (!steps[i]?.text.trim() && steps.length > 1) remove(i, false);
    else { flush(); setEditing(null); }
  };
  const onKey = (i: number) => (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") { e.preventDefault(); if (steps[i]?.text.trim()) insert(i + 1); else leave(i); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); leave(i); }
    else if (e.key === "Backspace" && !steps[i]?.text && steps.length > 1) { e.preventDefault(); remove(i, true); }
  };
  const answer = (i: number, text: string) =>
    update({ ...card, answers: plan.questions.map((_, j) => (j === i ? text : answers[j] ?? "")) }, false);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg" className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{plan.title}</DialogTitle>
          <DialogDescription>{plan.summary ?? count}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-5">
          {plan.questions.length > 0 && (
            <Questions ids={ids} questions={plan.questions} answers={answers} locked={locked} answer={answer} flush={flush} />
          )}
          <ol className="-mx-2 flex flex-col">
            {steps.map((s, i) => (
              <li key={i} className="group flex items-start gap-3 rounded-lg px-2 py-1.5 hover:bg-accent/40">
                <span
                  className={cn(
                    "mt-px flex size-5 shrink-0 items-center justify-center rounded-full bg-muted font-mono text-2xs text-muted-foreground tabular-nums",
                    !s.on && "opacity-50",
                  )}
                >
                  {i + 1}
                </span>
                {editing === i ? (
                  // Grows with its text: the hidden copy sizes the grid cell both share
                  // (field-sizing would do it alone, but not every browser Noveo runs in has it yet).
                  <div className="grid min-w-0 flex-1 text-ui leading-5.5 [&>*]:[grid-area:1/1]">
                    <span aria-hidden className="invisible whitespace-pre-wrap break-words">{s.text} </span>
                    <textarea
                      ref={field}
                      rows={1}
                      value={s.text}
                      onChange={(e) => patch(i, { text: e.target.value.replace(/\n/g, " ") }, false)}
                      onKeyDown={onKey(i)}
                      onBlur={() => leave(i)}
                      placeholder="Describe a step"
                      aria-label={`Step ${i + 1}`}
                      className="resize-none overflow-hidden break-words bg-transparent outline-none placeholder:text-muted-foreground/60"
                    />
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => setEditing(i)}
                    className={cn(
                      "min-w-0 flex-1 cursor-text text-left text-ui leading-5.5 break-words outline-none disabled:cursor-default",
                      !s.on && "text-muted-foreground line-through",
                    )}
                  >
                    <Inline text={s.text} />
                  </button>
                )}
                {!locked && editing !== i && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-6 shrink-0 rounded-md text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
                    onClick={() => patch(i, { on: !s.on }, true)}
                    aria-label={s.on ? `Skip step ${i + 1}` : `Keep step ${i + 1}`}
                    title={s.on ? "Skip" : "Keep"}
                  >
                    {s.on ? <X className="size-3.5" /> : <Undo2 className="size-3.5" />}
                  </Button>
                )}
              </li>
            ))}
            {drafting && (
              <li className="flex items-center gap-3 px-2 py-1.5 text-ui text-muted-foreground">
                <Spinner className="size-5 p-0.5" /> Writing the plan
              </li>
            )}
            {!locked && (
              <li className="px-1 pt-1">
                <Button variant="ghost" size="sm" className="h-7 gap-1.5 rounded-lg px-2 text-xs text-muted-foreground" onClick={() => insert(steps.length)}>
                  <Plus className="size-3.5" /> Add step
                </Button>
              </li>
            )}
          </ol>

          {!card.built && !card.revised && (
            <div className="flex flex-col gap-1.5 border-t pt-4">
              <label htmlFor={`${ids}-revise`} className="text-2xs font-medium text-muted-foreground">Ask for changes</label>
              <Textarea
                ref={box}
                id={`${ids}-revise`}
                value={request}
                onChange={(e) => setRequest(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); sendRevision(); }
                }}
                placeholder="What should change?"
                disabled={drafting}
                rows={2}
                className="min-h-16 resize-none text-ui"
              />
            </div>
          )}
        </DialogBody>
        {!card.built && !card.revised && (
          <DialogFooter>
            <Button variant="outline" onClick={sendRevision} disabled={!canBuild}>
              <PencilLine className="size-3.5" /> Revise
            </Button>
            <Button onClick={build} disabled={!canBuild}>
              <Hammer className="size-3.5" /> Build it
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * The plan's questions, first in the dialog: they're what to settle before building. Each one
 * offers the answers the plan suggested, as choices, and a field for anything else.
 */
function Questions({ ids, questions, answers, locked, answer, flush }: {
  ids: string;
  questions: string[];
  answers: string[];
  locked: boolean;
  answer(i: number, text: string): void;
  flush(): void;
}) {
  const parsed = useMemo(() => questions.map(questionOptions), [questions]);
  const answered = questions.filter((_, i) => answers[i]?.trim()).length;
  return (
    <section aria-labelledby={`${ids}-qs`} className="rounded-lg border bg-surface p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h4 id={`${ids}-qs`} className="flex items-center gap-2 text-ui font-medium">
          <MessageCircleQuestion className="size-3.5 text-muted-foreground" /> Before it builds
        </h4>
        <span className="text-2xs text-muted-foreground tabular-nums">{answered} of {questions.length} answered</span>
      </div>
      <ol className="flex flex-col divide-y">
        {parsed.map(({ text, options }, i) => {
          const value = answers[i] ?? "";
          const picked = options.includes(value.trim()) ? value.trim() : "";
          return (
            <li key={i} className="flex gap-3 py-3 first:pt-0 last:pb-0">
              <span
                className={cn(
                  "mt-px flex size-5 shrink-0 items-center justify-center rounded-full font-mono text-2xs tabular-nums",
                  value.trim() ? "bg-ok/15 text-ok-text" : "bg-muted text-muted-foreground",
                )}
              >
                {value.trim() ? <Check className="size-3" /> : i + 1}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <label htmlFor={`${ids}-q${i}`} className="text-ui leading-5">{text}</label>
                <div className="flex flex-wrap items-center gap-1.5">
                  {options.length > 0 && (
                    <ToggleGroup
                      type="single"
                      variant="outline"
                      size="sm"
                      spacing={1.5}
                      value={picked}
                      onValueChange={(v) => { answer(i, v); flush(); }}
                      disabled={locked}
                      aria-label={text}
                      className="flex-wrap"
                    >
                      {options.map((o) => (
                        <ToggleGroupItem
                          key={o}
                          value={o}
                          className="h-7 rounded-full px-3 text-xs font-normal data-[state=on]:border-primary/40 data-[state=on]:bg-primary/10 data-[state=on]:text-foreground"
                        >
                          {o}
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                  )}
                  <Input
                    id={`${ids}-q${i}`}
                    value={picked ? "" : value}
                    onChange={(e) => answer(i, e.target.value)}
                    onBlur={flush}
                    disabled={locked}
                    placeholder={options.length ? "Something else" : "Your answer"}
                    className="h-7 min-w-40 flex-1 rounded-full px-3 text-xs"
                  />
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
