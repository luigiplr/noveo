// A composer message as the factory takes it. Shared by the runtime and the message queue, so
// neither has to import the other.
import type { AppendMessage } from "@assistant-ui/react";
import type { PromptFile, PromptImage } from "@/ui/factory";

export type RefusedPrompt = { text: string; images?: PromptImage[]; files?: PromptFile[] };

/** A message's text, images and files, as the factory takes them. */
export function promptOf(m: AppendMessage): { text: string; images: PromptImage[]; files: PromptFile[] } {
  const text = m.content.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("\n\n");
  const files = (m.attachments ?? []).flatMap((a) =>
    a.type === "image" ? [] : [{ name: a.name, text: (a.content ?? []).flatMap((p) => (p.type === "text" ? [p.text] : [])).join("\n") }],
  );
  const parts = [...m.content, ...(m.attachments ?? []).flatMap((a) => a.content ?? [])];
  const images = parts.flatMap((p) => {
    if (p.type !== "image" || !p.image.startsWith("data:")) return [];
    const comma = p.image.indexOf(",");
    const mimeType = p.image.slice(5, p.image.indexOf(";"));
    return [{ url: p.image, data: p.image.slice(comma + 1), mimeType, ...(p.filename ? { name: p.filename } : {}) }];
  });
  return { text, images, files };
}
