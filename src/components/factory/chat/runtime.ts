// assistant-ui over the factory's own chat: an external-store runtime whose messages are
// the transcript in src/ui/factory.ts (useFactory), grouped into turns, and whose actions
// call the factory (send, stop, redoLast). The factory keeps owning the agent, the
// per-project session, its checkpoints and the persisted transcript.
import { useDeferredValue, useMemo, useRef } from "react";
import {
  SimpleImageAttachmentAdapter,
  useExternalStoreRuntime,
  type AppendMessage,
  type AttachmentAdapter,
  type PendingAttachment,
  type CompleteAttachment,
  type ThreadMessageLike,
} from "@assistant-ui/react";
import { redoLast, send, stop, useFactory, type ChatItem, type PromptImage } from "@/ui/factory";

/** What a tool-call part carries for the row that shows it. */
export type ToolArtifact = { arg: string; state: "run" | "done" | "error"; image?: string };
/** A meta line (the turn's timing and tokens, or an error) as a data part. */
export type MetaData = { text: string; tone?: "error" | "muted" };

type Part = Exclude<ThreadMessageLike["content"], string>[number];

function partOf(item: Exclude<ChatItem, { kind: "user" }>): Part {
  if (item.kind === "agent") return { type: "text", text: item.text };
  if (item.kind === "meta") return { type: "data-meta", data: { text: item.text, tone: item.tone } satisfies MetaData };
  const artifact: ToolArtifact = { arg: item.arg, state: item.state, ...(item.image ? { image: item.image } : {}) };
  return {
    type: "tool-call",
    toolCallId: item.callId,
    toolName: item.name,
    args: (item.input ?? (item.arg ? { arg: item.arg } : {})) as any,
    ...(item.state === "run" ? {} : { result: item.detail ?? "", isError: item.state === "error" }),
    artifact,
  };
}

type Group = { key: string; items: ChatItem[]; msg: ThreadMessageLike };

/** The transcript as messages: each user prompt, then everything the agent did after it as one reply. */
function useMessages(chat: ChatItem[], busy: boolean): ThreadMessageLike[] {
  // Groups whose items are the same objects keep their message, so the runtime re-renders only the turn that changed.
  const cache = useRef(new Map<string, Group>());
  return useMemo(() => {
    const groups: { key: string; role: "user" | "assistant"; items: ChatItem[] }[] = [];
    for (const item of chat) {
      const role = item.kind === "user" ? "user" : "assistant";
      const last = groups.at(-1);
      if (role === "assistant" && last?.role === "assistant") last.items.push(item);
      else groups.push({ key: `${role[0]}${item.id}`, role, items: [item] });
    }
    if (busy && groups.at(-1)?.role !== "assistant") groups.push({ key: "pending", role: "assistant", items: [] });

    const next = new Map<string, Group>();
    const out = groups.map((g, i) => {
      const running = busy && i === groups.length - 1 && g.role === "assistant";
      const key = `${g.key}${running ? ":run" : ""}`;
      const hit = cache.current.get(key);
      if (hit && hit.items.length === g.items.length && hit.items.every((x, j) => x === g.items[j])) {
        next.set(key, hit);
        return hit.msg;
      }
      let msg: ThreadMessageLike;
      if (g.role === "user") {
        const u = g.items[0] as Extract<ChatItem, { kind: "user" }>;
        msg = {
          id: g.key,
          role: "user",
          content: [
            ...(u.text ? [{ type: "text" as const, text: u.text }] : []),
            ...(u.images ?? []).map((im) => ({ type: "image" as const, image: im.url, ...(im.name ? { filename: im.name } : {}) })),
          ],
        };
      } else {
        msg = {
          id: g.key,
          role: "assistant",
          content: g.items.map((x) => partOf(x as Exclude<ChatItem, { kind: "user" }>)),
          status: running ? { type: "running" } : { type: "complete", reason: "stop" },
        };
      }
      next.set(key, { key, items: g.items, msg });
      return msg;
    });
    cache.current = next;
    return out;
  }, [chat, busy]);
}

/** The largest side an attached image keeps: big enough to read, small enough for a request. */
const MAX_SIDE = 1568;

async function shrink(file: File): Promise<PromptImage> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  let blob: Blob = file;
  if (scale < 1 || !/^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
    const c = new OffscreenCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    blob = await c.convertToBlob({ type: file.type === "image/png" ? "image/png" : "image/jpeg", quality: 0.88 });
  }
  bmp.close();
  const url = await new Promise<string>((r) => { const f = new FileReader(); f.onload = () => r(String(f.result)); f.readAsDataURL(blob); });
  return { url, data: url.slice(url.indexOf(",") + 1), mimeType: blob.type, name: file.name };
}

/** Images only (libfx takes PNG, JPEG, GIF and WebP), resized before they are sent. */
class ImageAttachments implements AttachmentAdapter {
  private inner = new SimpleImageAttachmentAdapter();
  accept = "image/png,image/jpeg,image/gif,image/webp";
  add(state: { file: File }): Promise<PendingAttachment> {
    return this.inner.add(state);
  }
  async send(attachment: PendingAttachment): Promise<CompleteAttachment> {
    const im = await shrink(attachment.file);
    return { ...attachment, status: { type: "complete" }, content: [{ type: "image", image: im.url, filename: im.name }] };
  }
  async remove() {}
}

/** A message's text and images, as the factory takes them. */
function promptOf(m: AppendMessage): { text: string; images: PromptImage[] } {
  const parts = [...m.content, ...(m.attachments ?? []).flatMap((a) => a.content ?? [])];
  const text = parts.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("\n\n");
  const images = parts.flatMap((p) => {
    if (p.type !== "image" || !p.image.startsWith("data:")) return [];
    const comma = p.image.indexOf(",");
    const mimeType = p.image.slice(5, p.image.indexOf(";"));
    return [{ url: p.image, data: p.image.slice(comma + 1), mimeType, ...(p.filename ? { name: p.filename } : {}) }];
  });
  return { text, images };
}

/** A turn that can't start says why within a moment; one that starts keeps running. */
async function started(run: Promise<string | null>): Promise<string | null> {
  const quick = await Promise.race([run, new Promise<"running">((r) => setTimeout(() => r("running"), 50))]);
  return typeof quick === "string" && quick !== "running" ? quick : null;
}

export function useFactoryRuntime(onRefused: (why: string, prompt: { text: string }) => void) {
  // A streamed reply updates the transcript once per delta: React renders the thread at low
  // priority and skips stale versions, so typing and the rest of the page stay responsive.
  const chat = useDeferredValue(useFactory((s) => s.chat));
  const busy = useFactory((s) => s.busy);
  const messages = useMessages(chat, busy);
  const attachments = useMemo(() => new ImageAttachments(), []);
  const refused = useRef(onRefused);
  refused.current = onRefused;

  return useExternalStoreRuntime<ThreadMessageLike>({
    messages,
    convertMessage: (m) => m,
    isRunning: busy,
    onNew: async (m) => {
      const p = promptOf(m);
      const why = await started(send(p.text, p.images));
      if (why) refused.current(why, p);
    },
    // Only the last prompt can be edited: the conversation goes back to before it.
    onEdit: async (m) => {
      const p = promptOf(m);
      const why = await started(redoLast(p.text, p.images.length ? p.images : undefined));
      if (why) refused.current(why, p);
    },
    onReload: async () => {
      const why = await started(redoLast());
      if (why) refused.current(why, { text: "" });
    },
    onCancel: async () => stop(),
    adapters: { attachments },
  });
}
