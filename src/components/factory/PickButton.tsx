// Visual edit: the preview toolbar's picker toggle, and the picked element's chip in the composer.
// The picker itself (src/ui/inspect.ts, with bippy) loads on the first press.
import { useEffect } from "react";
import { useAui } from "@assistant-ui/react";
import { SquareDashedMousePointer, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useFactory } from "@/ui/factory";
import { pickChip, setPick, takeDraft, usePick } from "@/ui/selection";

const picker = () => import("@/ui/inspect");

export function PickButton() {
  const { picking } = usePick();
  const ready = useFactory((s) => s.linuxReady && s.frame.loaded && s.viewing === null);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          disabled={!ready}
          className={picking ? "size-7 bg-accent text-foreground" : "size-7 text-muted-foreground hover:text-foreground"}
          onClick={() => void picker().then((m) => (picking ? m.stopPicking() : m.startPicking()))}
          aria-label="Select an element"
          aria-pressed={picking}
        >
          <SquareDashedMousePointer className="size-3.5" strokeWidth={1.75} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{picking ? "Stop selecting" : "Select an element"}</TooltipContent>
    </Tooltip>
  );
}

/** The picked element, above the message it goes out with. It also takes the design panel's "Ask the agent" into the composer. */
export function PickChip() {
  const { current } = usePick();
  const aui = useAui();
  useEffect(() => {
    const draft = takeDraft();
    if (draft === null) return;
    // What the person already typed stays; the panel's changes go after it.
    const composer = aui.composer();
    const typed = composer.getState().text.trim();
    const text = draft ? (typed ? `${typed}\n${draft}` : draft) : typed;
    if (text !== typed) composer.setText(text);
    const input = document.querySelector<HTMLTextAreaElement>(".chat-input");
    input?.focus();
    requestAnimationFrame(() => input?.setSelectionRange(text.length, text.length));
  });
  if (!current) return null;
  const chip = pickChip(current);
  return (
    <div className="group relative flex h-14 max-w-[16rem] min-w-0 items-center gap-2 rounded-lg border bg-muted/40 py-1 pr-7 pl-1.5">
      {current.image
        ? <img src={current.image.url} alt="" className="size-11 shrink-0 rounded-md border bg-background object-contain" />
        : <SquareDashedMousePointer className="mx-1.5 size-4 shrink-0 text-muted-foreground" />}
      <span className="min-w-0">
        <span className="block truncate text-[12.5px] font-medium">{chip.title}</span>
        <span className={current.file ? "block truncate font-mono text-[11px] text-muted-foreground" : "block truncate text-[11px] text-muted-foreground"}>{chip.detail}</span>
      </span>
      <button
        type="button"
        onClick={() => setPick(null)}
        aria-label="Remove the selected element"
        className="absolute top-0.5 right-0.5 grid size-5 place-items-center rounded-full bg-background/90 text-foreground opacity-60 shadow-sm transition group-hover:opacity-100 focus-visible:opacity-100"
      >
        <X className="size-3" />
      </button>
    </div>
  );
}

/** The pick in a sent message: what was selected, in one line. */
export function SentPickChip({ label }: { label: string }) {
  return (
    <div className="flex h-8 max-w-[18rem] min-w-0 items-center gap-1.5 rounded-lg border bg-background px-2.5 text-[12px] text-muted-foreground">
      <SquareDashedMousePointer className="size-3.5 shrink-0" />
      <span className="truncate">{label}</span>
    </div>
  );
}
