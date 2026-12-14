// The agent's questions (ask_user, src/agent.ts): a card above the composer while the turn waits
// for the answers. Each question shows its options as choices, and a line to answer in your own
// words; one question answers on a click. Typing in the composer and sending answers too
// (factory.ts send). Stop cancels the turn and the card with it.
import { useEffect, useRef, useState } from "react";
import { KeyRound, MessageCircleQuestion } from "lucide-react";
import { Button } from "@/components/ui/button";
import { answerQuestion, DECIDE, useFactory } from "@/ui/factory";
import { cn } from "@/ui/utils";
import { NO_AUTOFILL } from "@/components/ui/input";

export function QuestionCard() {
  const q = useFactory((s) => s.question);
  const [picked, setPicked] = useState<string[]>([]);
  const [typed, setTyped] = useState<string[]>([]);
  const first = useRef<HTMLButtonElement>(null);
  // A new question starts with nothing picked, and takes the focus.
  const [shownId, setShownId] = useState(q?.id);
  if (shownId !== q?.id) { setShownId(q?.id); setPicked([]); setTyped([]); }
  useEffect(() => {
    first.current?.focus({ preventScroll: true });
  }, [q?.id]);
  if (!q) return null;
  const answers = q.questions.map((_, i) => typed[i]?.trim() || picked[i] || "");
  const ready = answers.every(Boolean);
  const one = q.questions.length === 1;
  const pick = (i: number, label: string) => {
    if (one) { void answerQuestion([label]); return; }
    setPicked((p) => { const n = [...p]; n[i] = label; return n; });
    setTyped((t) => { const n = [...t]; n[i] = ""; return n; });
  };
  return (
    <div className="mb-2 rounded-2xl border border-agent/30 bg-surface px-4 py-3.5 animate-in fade-in slide-in-from-bottom-1 duration-200" role="region" aria-label="The agent asks">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg border bg-background text-agent">
          <MessageCircleQuestion className="size-4" />
        </span>
        <div className="min-w-0 flex-1 space-y-3.5">
          {q.questions.map((item, i) => (
            <div key={i}>
              <p className="text-ui leading-relaxed font-medium">{item.question}</p>
              {item.secret && (
                <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <KeyRound className="size-3.5 shrink-0" />
                  <span>Saved in this browser as <span className="font-mono">{item.secret}</span>. The agent never sees it.</span>
                </p>
              )}
              {!!item.options?.length && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {item.options.map((o, k) => (
                    <button
                      key={o.label}
                      ref={i === 0 && k === 0 ? first : undefined}
                      type="button"
                      title={o.description}
                      onClick={() => pick(i, o.label)}
                      className={cn(
                        "rounded-full border px-3 py-1 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none",
                        picked[i] === o.label && !typed[i]?.trim() ? "border-agent bg-agent text-white" : "bg-background text-foreground/85 hover:border-foreground/25",
                      )}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              )}
              <input
                {...NO_AUTOFILL}
                {...(item.secret ? { type: "password", spellCheck: false, "aria-label": item.secret } : {})}
                value={typed[i] ?? ""}
                onChange={(e) => setTyped((t) => { const n = [...t]; n[i] = e.target.value; return n; })}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  if (one && e.currentTarget.value.trim()) void answerQuestion([e.currentTarget.value.trim()]);
                  else if (ready) void answerQuestion(answers);
                }}
                placeholder={item.secret ? "Paste it here" : item.options?.length ? "Or in your own words…" : "Your answer…"}
                className="mt-2 h-8 w-full rounded-lg border bg-background px-2.5 text-ui outline-none placeholder:text-muted-foreground/70 focus:border-ring"
              />
            </div>
          ))}
          <div className="flex items-center justify-end gap-2">
            <Button size="sm" variant="ghost" className="h-8 text-muted-foreground" onClick={() => answerQuestion(q.questions.map(() => DECIDE))}>
              {q.questions.every((x) => x.secret) ? "Skip" : "Decide for me"}
            </Button>
            {(!one || !q.questions[0]!.options?.length) && (
              <Button size="sm" className="h-8 rounded-lg px-3" disabled={!ready} onClick={() => answerQuestion(answers)}>Answer</Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
