// The bar at the foot of the preview while you mark it up: which tool is on (Edit, the element
// picker and design panel; Comment, pins), what a click does, and the way out. Shown only while
// one of the two is on, so the mode is never on without saying so.
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Segmented } from "@/components/ui/segmented";
import { getComments, setMode, useComments } from "@/comments/store";
import { previewFrame } from "@/ui/factory";
import { usePick } from "@/ui/selection";

const picker = () => import("@/ui/inspect");

type Tool = "edit" | "comment";

async function choose(tool: Tool) {
  if (tool === "comment") { setMode(true); return; } // the comments layer stops the picker
  setMode(false);
  (await picker()).startPicking();
}

async function done() {
  setMode(false);
  (await picker()).stopPicking();
}

export function MarkupBar() {
  const { picking, current } = usePick();
  const commenting = useComments((s) => s.mode);
  // Esc leaves comment mode from anywhere in the app too (the page's own Esc is the comments layer's),
  // unless a thread or a new note is open: that Esc closes it first.
  useEffect(() => {
    if (!commenting) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "Escape" || getComments().open || getComments().draft || t?.closest?.("input,textarea,select,[contenteditable],[role=dialog],[role=menu]")) return;
      setMode(false);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [commenting]);
  // Entering the mode puts focus in the page, so Esc (and C) reach it at once.
  const on = picking || commenting;
  useEffect(() => {
    if (!on) return;
    const t = document.activeElement as HTMLElement | null;
    if (t && /^(INPUT|TEXTAREA)$/.test(t.tagName)) t.blur();
    try { previewFrame()?.iframe.contentWindow?.focus(); } catch {}
  }, [on]);
  if (!on) return null;
  const tool: Tool = commenting ? "comment" : "edit";
  const hint = commenting ? "Click to comment" : current ? "Alt ↑ ↓ to move · double-click to type" : "Click to select";
  return (
    <div
      role="toolbar"
      aria-label="Markup"
      className="absolute bottom-3 left-1/2 z-[41] flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-1.5 rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg animate-in fade-in slide-in-from-bottom-1 duration-150"
    >
      <Segmented<Tool>
        size="sm"
        fill={false}
        aria-label="Tool"
        value={tool}
        onValueChange={(t) => void choose(t)}
        options={[{ value: "edit", label: "Edit" }, { value: "comment", label: "Comment" }]}
      />
      <span className="truncate px-1 text-xs text-muted-foreground max-[520px]:hidden">{hint}</span>
      <Kbd className="max-[420px]:hidden">Esc</Kbd>
      <Button size="sm" className="h-7 px-3 text-xs" onClick={() => void done()}>Done</Button>
    </div>
  );
}
