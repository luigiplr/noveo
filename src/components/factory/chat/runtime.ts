// assistant-ui over the factory's own chat: an external-store runtime whose messages are
// the transcript in src/ui/factory.ts (useFactory), grouped into turns, and whose actions
// call the factory (send, stop, redoLast). The factory keeps owning the agent, the
// per-project session, its checkpoints and the persisted transcript.
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  CompositeAttachmentAdapter,
  SimpleImageAttachmentAdapter,
  useExternalStoreRuntime,
  type AppendMessage,
  type AttachmentAdapter,
  type PendingAttachment,
  type CompleteAttachment,
  type ThreadMessageLike,
} from "@assistant-ui/react";
import type { Cost } from "@/ui/prices";
import type { PlanCardState } from "@/plan";
import { createChatQueue } from "./queue";
import { redoLast, send, stop, useFactory, type ChatItem, type PromptFile, type PromptImage } from "@/ui/factory";
import { ask as askRoom, live } from "@/collab/session";

/** What a tool-call part carries for the row that shows it. */
export type ToolArtifact = { arg: string; state: "run" | "done" | "error"; image?: string; steps?: { id: string; name: string; arg: string; state: "run" | "done" | "error" }[] };
/** A meta line (the turn's timing and tokens, or an error) as a data part. */
/** A plan turn's reply (src/plan.ts), shown as the plan card. */
export type PlanData = { id: number; text: string; card?: PlanCardState };
export type MetaData = { text: string; tone?: "error" | "muted"; cost?: Cost; checkpoint?: string };

type Part = Exclude<ThreadMessageLike["content"], string>[number];
type ToolArgs = NonNullable<Extract<Part, { type: "tool-call" }>["args"]>;

function partOf(item: Exclude<ChatItem, { kind: "user" }>): Part {
  if (item.kind === "agent") return item.plan ? { type: "data-plan", data: { id: item.id, text: item.text, ...(item.card ? { card: item.card } : {}) } satisfies PlanData } : { type: "text", text: item.text };
  if (item.kind === "meta") return { type: "data-meta", data: { text: item.text, tone: item.tone, ...(item.cost ? { cost: item.cost } : {}), ...(item.checkpoint ? { checkpoint: item.checkpoint } : {}) } satisfies MetaData };
  const artifact: ToolArtifact = { arg: item.arg, state: item.state, ...(item.image ? { image: item.image } : {}), ...(item.steps ? { steps: item.steps } : {}) };
  return {
    type: "tool-call",
    toolCallId: item.callId,
    toolName: item.name,
    args: (item.input ?? (item.arg ? { arg: item.arg } : {})) as ToolArgs,
    ...(item.state === "run" ? {} : { result: item.detail ?? "", isError: item.state === "error" }),
    artifact,
  };
}

type Group = { running: boolean; items: ChatItem[]; msg: ThreadMessageLike };

// Groups whose items are the same objects keep their message, so the runtime re-renders only the
// turn that changed. Keyed by a group's first item: a message is a pure function of its items.
const groupCache = new WeakMap<ChatItem, Group>();
const PENDING: ThreadMessageLike = { id: "pending", role: "assistant", content: [], status: { type: "running" } };

/** The transcript as messages: each user prompt, then everything the agent did after it as one reply. */
function useMessages(chat: ChatItem[], busy: boolean): ThreadMessageLike[] {
  return useMemo(() => {
    const groups: { key: string; role: "user" | "assistant"; items: ChatItem[] }[] = [];
    for (const item of chat) {
      const role = item.kind === "user" ? "user" : "assistant";
      const last = groups.at(-1);
      if (role === "assistant" && last?.role === "assistant") last.items.push(item);
      else groups.push({ key: `${role[0]}${item.id}`, role, items: [item] });
    }
    if (busy && groups.at(-1)?.role !== "assistant") groups.push({ key: "pending", role: "assistant", items: [] });

    return groups.map((g, i) => {
      const running = busy && i === groups.length - 1 && g.role === "assistant";
      const first = g.items[0];
      if (!first) return PENDING;
      const hit = groupCache.get(first);
      if (hit && hit.running === running && hit.items.length === g.items.length && hit.items.every((x, j) => x === g.items[j])) return hit.msg;
      let msg: ThreadMessageLike;
      if (g.role === "user") {
        const u = g.items[0] as Extract<ChatItem, { kind: "user" }>;
        msg = {
          id: g.key,
          role: "user",
          ...(u.by ? { metadata: { custom: { by: u.by, ...(u.ai ? { ai: u.ai } : {}) } } } : {}),
          content: [
            ...(u.text ? [{ type: "text" as const, text: u.text }] : []),
            ...(u.images ?? []).map((im) => ({ type: "image" as const, image: im.url, ...(im.name ? { filename: im.name } : {}) })),
            ...(u.files?.length ? [{ type: "data-files" as const, data: u.files.map((f) => ({ name: f.name, lines: f.text.split("\n").length })) }] : []),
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
      groupCache.set(first, { running, items: g.items, msg });
      return msg;
    });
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

const TEXT_TYPES = /^(text\/|application\/(json|javascript|typescript|xml|x-sh|x-yaml|yaml|toml|sql|graphql))/;
const TEXT_NAMES = /\.(txt|md|mdx|js|jsx|mjs|cjs|ts|tsx|mts|json|jsonc|css|scss|html|htm|xml|svg|csv|tsv|yaml|yml|toml|ini|env|sh|bash|zsh|py|rb|go|rs|java|kt|swift|c|h|cc|cpp|hpp|cs|php|sql|graphql|gql|vue|svelte|astro|lock|log)$/i;
const MAX_TEXT = 200_000;

/** Why the composer refused a file: shown as the composer's hint (ChatPane). */
export const attachRefusals = new Set<(why: string) => void>();
const refuse = (why: string): never => {
  for (const l of attachRefusals) l(why);
  throw new Error(why);
};

const MAX_PDF = 40 * 2 ** 20;
const isPdfFile = (file: File) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

/** Text and code files (and long pastes): sent to the model as text. A PDF goes as its text, read in this tab (a Web Worker). */
class TextAttachments implements AttachmentAdapter {
  accept = "text/*,application/json,application/javascript,application/pdf,.md,.mdx,.js,.jsx,.mjs,.ts,.tsx,.json,.css,.html,.csv,.yaml,.yml,.toml,.sh,.py,.sql,.svg,.txt";
  async add({ file }: { file: File }): Promise<PendingAttachment> {
    if (isPdfFile(file)) {
      if (file.size > MAX_PDF) refuse(`${file.name} is too big to read (over 40 MB).`);
    } else {
      if (!TEXT_TYPES.test(file.type) && !TEXT_NAMES.test(file.name)) refuse(`${file.name} isn't a text file.`);
      if (file.size > MAX_TEXT) refuse(`${file.name} is too big to send (over 200 KB).`);
    }
    return { id: `${file.name}-${file.size}-${file.lastModified}`, type: "document", name: file.name, contentType: file.type || "text/plain", file, status: { type: "requires-action", reason: "composer-send" } };
  }
  async send(attachment: PendingAttachment): Promise<CompleteAttachment> {
    if (!isPdfFile(attachment.file)) return { ...attachment, status: { type: "complete" }, content: [{ type: "text", text: await attachment.file.text() }] };
    const { pdfText } = await import("@/mcp/webWorker");
    const pdf = await pdfText(new Uint8Array(await attachment.file.arrayBuffer()));
    if (pdf.text.replace(/--- Page \d+ ---|\s/g, "").length < 40) refuse(`${attachment.file.name} has almost no text (probably scanned pages). Attach the pages as images instead.`);
    const text = pdf.text.length > MAX_TEXT ? `${pdf.text.slice(0, MAX_TEXT)}\n…(the rest of the ${pdf.pages} pages was cut)` : pdf.text;
    return { ...attachment, status: { type: "complete" }, content: [{ type: "text", text }] };
  }
  async remove() {}
}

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

/** A turn that can't start says why within a moment; one that starts keeps running. */
async function started(run: Promise<string | null>): Promise<string | null> {
  const quick = await Promise.race([run, new Promise<"running">((r) => setTimeout(() => r("running"), 50))]);
  return typeof quick === "string" && quick !== "running" ? quick : null;
}

export type RefusedPrompt = { text: string; images?: PromptImage[]; files?: PromptFile[] };

export function useFactoryRuntime(onRefused: (why: string, prompt: RefusedPrompt) => void) {
  // A streamed reply updates the transcript once per delta: React renders the thread at low
  // priority and skips stale versions, so typing and the rest of the page stay responsive.
  const chat = useDeferredValue(useFactory((s) => s.chat));
  const busy = useFactory((s) => s.busy);
  // A turn running in the fx terminal shows as running too (its live status line); Stop and the queue stay the Chat's.
  const fxTurn = useFactory((s) => s.fxTurn);
  const messages = useMessages(chat, busy || fxTurn);
  const attachments = useMemo(() => new CompositeAttachmentAdapter([new ImageAttachments(), new TextAttachments()]), []);
  const refused = useRef(onRefused);
  useEffect(() => {
    refused.current = onRefused;
  });
  // A prompt that didn't start goes back to the composer, after assistant-ui has cleared it.
  const composer = useRef<{ setText: (text: string) => void } | null>(null);
  const refuse = (why: string, p: RefusedPrompt) => {
    refused.current(why, p);
    if (p.text) queueMicrotask(() => composer.current?.setText(p.text));
  };
  // oxlint-disable-next-line react/refs -- the queue keeps the callback for a refused send; it never runs in render
  const [queue] = useState(() => createChatQueue((why, p) => refuse(why, p)));
  useEffect(() => queue.watch(), [queue]);

  const runtime = useExternalStoreRuntime<ThreadMessageLike>({
    messages,
    convertMessage: (m) => m,
    isRunning: busy,
    // New messages go through the queue: at once when idle, after the turn when busy.
    queue: queue.controller.adapter,
    onNew: async (m) => {
      const p = promptOf(m);
      // In a shared session every ask goes through the room's queue (src/collab/turns.ts).
      if (live()) { const why = askRoom(p.text, p.images, p.files); if (why) refuse(why, p); return; }
      const why = await started(send(p.text, p.images, p.files));
      if (why) refuse(why, p);
    },
    // Only the last prompt can be edited: the conversation goes back to before it.
    onEdit: async (m) => {
      const p = promptOf(m);
      // A shared transcript isn't rewound: the edited ask is asked again, after the others.
      if (live()) { const why = askRoom(p.text, p.images, p.files); if (why) refuse(why, p); return; }
      const why = await started(redoLast(p.text, p.images.length ? p.images : undefined, p.files.length ? p.files : undefined));
      if (why) refuse(why, p);
    },
    onReload: async () => {
      if (live()) return;
      const why = await started(redoLast());
      if (why) refused.current(why, { text: "" });
    },
    onCancel: async () => {
      queue.recall(runtime.thread.composer);
      stop();
    },
    adapters: { attachments },
  });
  useEffect(() => {
    composer.current = runtime.thread.composer;
  }, [runtime]);
  return { runtime, queue };
}
