// Start from a picture: a screenshot or a design goes in as an image attachment (the composer's
// own adapter, chat/runtime.ts) with a first prompt that says how to build it. Paste and drop
// already attach images in the composer; this adds a picker and drop target on the empty state, and a chip that
// writes the prompt once an image is attached to an empty message.
import { useRef, useState } from "react";
import { useAui, useAuiState } from "@assistant-ui/react";
import ImageUp from "lucide-react/icons/image-up";
import Wand2 from "lucide-react/icons/wand-sparkles";
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/ui/utils";

/** The guided first prompt. It's put in the composer, so the visitor sees and can edit it. */
const DESIGN_PROMPT =
  "Build this page to match the picture. Read ~/.factory/skills/design/SKILL.md first. Use Next.js with Tailwind, make it responsive, split it into real components, and fill it with sensible placeholder content.";

const IMAGES = "image/png,image/jpeg,image/gif,image/webp";

/** Paste is the quick way in; the hint names the shortcut this keyboard has. */
const PASTE = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘V" : "Ctrl V";

/** The empty state's row: pick or drop an image, attach it, and fill in the prompt. */
export function FromPictureButton() {
  const aui = useAui();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const pick = async (files: FileList | null) => {
    const file = [...(files ?? [])].find((f) => IMAGES.split(",").includes(f.type));
    if (!file) return;
    const composer = aui.composer;
    await composer.addAttachment(file).catch(() => {});
    if (!composer.getState().text.trim()) composer.setText(DESIGN_PROMPT);
    document.querySelector<HTMLTextAreaElement>(".chat-input")?.focus();
  };
  const files = (e: React.DragEvent) => e.dataTransfer.types.includes("Files");
  return (
    <>
      <Item
        asChild
        size="sm"
        variant="outline"
        className={cn(
          "mt-3 w-full cursor-pointer rounded-xl border-dashed text-left hover:border-foreground/25 hover:bg-muted/40",
          over && "border-agent bg-agent-soft/40 hover:border-agent hover:bg-agent-soft/40",
        )}
      >
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(e) => { if (!files(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; setOver(true); }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
          onDrop={(e) => { if (!files(e)) return; e.preventDefault(); setOver(false); void pick(e.dataTransfer.files); }}
        >
          <ItemMedia variant="icon" className={cn("text-muted-foreground transition-colors group-hover/item:text-foreground", over && "border-agent/40 text-agent")}>
            <ImageUp />
          </ItemMedia>
          <ItemContent className="gap-0.5">
            <ItemTitle>{over ? "Drop to start" : "Start from a screenshot or design"}</ItemTitle>
            <ItemDescription>Drop an image here or choose one</ItemDescription>
          </ItemContent>
          <ItemActions className="hidden items-center gap-1.5 text-xs text-muted-foreground sm:flex">
            or paste <Kbd>{PASTE}</Kbd>
          </ItemActions>
        </button>
      </Item>
      <input
        ref={input}
        type="file"
        accept={IMAGES}
        hidden
        onChange={(e) => { void pick(e.currentTarget.files); e.currentTarget.value = ""; }}
      />
    </>
  );
}

/** In the composer: an image is attached and nothing is typed yet. */
export function MatchDesignChip() {
  const aui = useAui();
  const show = useAuiState((s) => !s.composer.text.trim() && s.composer.attachments.some((a) => a.type === "image"));
  if (!show) return null;
  return (
    <button
      type="button"
      onClick={() => {
        aui.composer.setText(DESIGN_PROMPT);
        document.querySelector<HTMLTextAreaElement>(".chat-input")?.focus();
      }}
      className="flex h-7 items-center gap-1.5 self-end rounded-lg border px-2.5 text-xs text-muted-foreground transition-colors hover:border-foreground/25 hover:text-foreground"
    >
      <Wand2 className="size-3.5" /> Build this design
    </button>
  );
}
