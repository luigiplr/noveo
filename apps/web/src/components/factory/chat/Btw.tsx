// /btw, as in Claude Code: a quick side question about the conversation, answered without
// tools and without joining it. It can be asked while a turn runs; the answer shows as an
// aside above the composer until dismissed, and it is not saved or sent to the fx terminal.
import { useCallback, useEffect, useRef, useState } from "react";
import X from "lucide-react/icons/x";
import { askBtw } from "@/ui/factory";
import { Button } from "@/components/ui/button";

export type Aside = { id: number; question: string; answer: string; state: "asking" | "done" | "error" };

let seq = 0;

export function useBtw() {
  const [asides, setAsides] = useState<Aside[]>([]);
  const controllers = useRef(new Map<number, AbortController>());
  useEffect(() => () => { for (const c of controllers.current.values()) c.abort(); }, []);
  const ask = useCallback((question: string) => {
    const patch = (id: number, p: Partial<Aside>) => setAsides((list) => list.map((a) => (a.id === id ? { ...a, ...p } : a)));
    const id = ++seq;
    const ctl = new AbortController();
    controllers.current.set(id, ctl);
    setAsides((list) => [...list.slice(-2), { id, question, answer: "", state: "asking" }]);
    askBtw(question, (answer) => patch(id, { answer }), ctl.signal).then(
      (answer) => patch(id, { answer: answer || "No answer.", state: "done" }),
      (err) => patch(id, { answer: err instanceof Error ? err.message.split("\n")[0] : String(err), state: "error" }),
    ).finally(() => controllers.current.delete(id));
  }, []);
  const dismiss = useCallback((id: number) => {
    controllers.current.get(id)?.abort();
    setAsides((list) => list.filter((a) => a.id !== id));
  }, []);
  return { asides, ask, dismiss };
}

export function BtwAsides({ asides, dismiss }: { asides: Aside[]; dismiss: (id: number) => void }) {
  if (!asides.length) return null;
  return (
    <div className="mb-2 flex flex-col gap-2">
      {asides.map((a) => (
        <div key={a.id} className="relative rounded-xl border border-dashed bg-surface px-3.5 py-2.5 text-ui" role="note" aria-label="Side question">
          <div className="flex items-baseline gap-2 pr-6">
            <span className="shrink-0 text-2xs font-medium tracking-wide text-muted-foreground uppercase">btw</span>
            <span className="min-w-0 truncate text-muted-foreground">{a.question}</span>
          </div>
          <div className={a.state === "error" ? "mt-1 text-xs text-destructive" : "mt-1 max-h-56 overflow-y-auto text-foreground/90"}>
            {a.state === "asking" && !a.answer ? <span className="text-shimmer">Thinking</span> : a.state === "error" ? a.answer : <p className="leading-relaxed whitespace-pre-wrap">{a.answer}</p>}
          </div>
          <Button type="button" variant="ghost" size="icon-xs" onClick={() => dismiss(a.id)} aria-label="Dismiss" className="absolute top-2 right-2 size-4.5 rounded text-muted-foreground hover:text-foreground">
            <X className="size-3.5" />
          </Button>
        </div>
      ))}
    </div>
  );
}
