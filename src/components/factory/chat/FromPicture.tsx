// Start from a picture: a screenshot or a design goes in as an image attachment (the composer's
// own adapter, chat/runtime.ts) with a first prompt that says how to build it. Paste and drop
// already attach images in the composer; this adds a picker on the empty state, and a chip that
// writes the prompt once an image is attached to an empty message.
import { useRef } from "react";
import { useAui, useAuiState } from "@assistant-ui/react";
import { ImageUp, Wand2 } from "lucide-react";

/** The guided first prompt. It's put in the composer, so the visitor sees and can edit it. */
export const DESIGN_PROMPT =
  "Build this page to match the picture. Read ~/.factory/skills/design/SKILL.md first. Use Next.js with Tailwind, make it responsive, split it into real components, and fill it with sensible placeholder content.";

const IMAGES = "image/png,image/jpeg,image/gif,image/webp";

/** The empty state's button: pick an image, attach it, and fill in the prompt. */
export function FromPictureButton() {
  const aui = useAui();
  const input = useRef<HTMLInputElement>(null);
  const pick = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const composer = aui.composer();
    await composer.addAttachment(file).catch(() => {});
    if (!composer.getState().text.trim()) composer.setText(DESIGN_PROMPT);
    document.querySelector<HTMLTextAreaElement>(".chat-input")?.focus();
  };
  return (
    <>
      <button
        type="button"
        onClick={() => input.current?.click()}
        className="mt-3 flex w-full items-center gap-2.5 rounded-xl border border-dashed px-3.5 py-2.5 text-left text-[13px] text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
      >
        <ImageUp className="size-4 shrink-0" />
        <span className="min-w-0 flex-1">Start from a screenshot or design</span>
        <span className="hidden shrink-0 text-[12px] text-muted-foreground/70 sm:inline">or paste one</span>
      </button>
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
        aui.composer().setText(DESIGN_PROMPT);
        document.querySelector<HTMLTextAreaElement>(".chat-input")?.focus();
      }}
      className="flex h-7 items-center gap-1.5 self-end rounded-lg border px-2.5 text-[12.5px] text-muted-foreground transition-colors hover:border-foreground/25 hover:text-foreground"
    >
      <Wand2 className="size-3.5" /> Build this design
    </button>
  );
}
