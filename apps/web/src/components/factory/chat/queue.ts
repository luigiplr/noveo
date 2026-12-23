// assistant-ui's message queue (createMessageQueue), fed by the factory's busy flag. A text
// message can steer the running fx turn at its next safe point, or explicitly wait in the
// queue. An open question is answered at once; Stop hands queued messages back to the composer.
import { createMessageQueue, type AppendMessage, type MessageQueueController, type QueueItemState } from "@assistant-ui/react";
import { getState, onFactory, send, steerTurn, type PromptImage } from "@/ui/factory";
import { ask as askRoom, live } from "@/collab/session";
import { promptOf, type RefusedPrompt } from "./prompt";

type Prompt = ReturnType<typeof promptOf>;

type Composer = {
  getState(): { text: string };
  setText(text: string): void;
  addAttachment(file: File): Promise<void>;
};

export type ChatQueue = {
  controller: MessageQueueController;
  /** Takes a queued message out and puts it in the composer, ahead of what is there. */
  edit(id: string, composer: Composer): void;
  /** Stop: every queued message goes back to the composer, so nothing is sent unasked. */
  recall(composer: Composer): void;
  /** Follows the factory's turns (and project switches); returns the unsubscribe. */
  watch(): () => void;
};

export function createChatQueue(onRefused: (why: string, prompt: RefusedPrompt) => void): ChatQueue {
  // The queue keeps only text and image parts of an item; its original message keeps the files too.
  const originals = new Map<string, AppendMessage>();
  const promptFor = (item: QueueItemState): Prompt => {
    const m = originals.get(item.id);
    return m ? promptOf(m) : { text: item.parts.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("\n\n"), images: [], files: [] };
  };
  const controller = createMessageQueue({
    run(message, { steer: now }) {
      const rest = [...controller.adapter.steerItems, ...controller.adapter.items];
      // The dispatched item has left its lane: forget its original.
      for (const id of originals.keys()) if (!rest.some((i) => i.id === id)) originals.delete(id);
      const p = promptOf(message);
      // A shared session's owner runs the turn. A guest asks the room; it never steers that
      // owner's local fx session directly.
      if (live()) {
        const why = askRoom(p.text, p.images, p.files);
        if (why) onRefused(why, p);
        // The room's own queue holds it now, and its turn may run in another tab: with no turn here
        // to end, this queue would keep the next message forever.
        if (!now && !getState().busy) { controller.notifyBusy(); controller.notifyIdle(); }
        return;
      }
      const turn = now ? steerTurn(p.text, p.images, p.files) : send(p.text, p.images, p.files);
      if (now) {
        void turn.then((why) => { if (why) onRefused(why, p); });
        return;
      }
      // send sets busy synchronously when the turn starts, and the listener below marks the edge.
      if (getState().busy) return;
      // It didn't start (no model yet, Linux still booting): this message and any queued after it
      // go back to the composer as one, with the reason.
      const all = [p, ...rest.map(promptFor)];
      const back = {
        text: all.map((x) => x.text).filter(Boolean).join("\n\n"),
        images: all.flatMap((x) => x.images),
        files: all.flatMap((x) => x.files),
      };
      controller.clear();
      originals.clear();
      controller.notifyBusy();
      controller.notifyIdle();
      void turn.then((why) => { if (why) onRefused(why, back); });
    },
    // assistant-ui cancels its active dispatch before a steer. The fx turn stays alive:
    // steerTurn joins the instruction to it instead of cancelling the model's work.
    cancel() {},
  });

  // While the agent waits on a question, what is typed answers it; it doesn't queue behind the turn.
  const adapter = controller.adapter;
  const remember = (lane: () => readonly { id: string }[], push: (m: AppendMessage) => void) => (m: AppendMessage) => {
    if (getState().question && promptOf(m).text) { void send(promptOf(m).text); return; }
    push(m);
    const last = lane().at(-1);
    if (last && !originals.has(last.id)) originals.set(last.id, m);
  };
  // Patched in place: the runtime keys its dispatch bookkeeping on this adapter object.
  adapter.enqueue = remember(() => adapter.items, adapter.enqueue.bind(adapter));
  const steerNow = adapter.steer.bind(adapter);
  adapter.steer = (m) => {
    // fx can join text to a running turn; an image becomes its next turn, so keep it queued.
    if (promptOf(m).images.length) { adapter.enqueue(m); return; }
    remember(() => adapter.steerItems, steerNow)(m);
  };
  const remove = adapter.remove.bind(adapter);
  adapter.remove = (id) => { originals.delete(id); remove(id); };

  // Turn edges, from the factory's busy flag. Edits and retries start turns too; queued messages wait for those as well.
  let busy = false;
  let project = getState().projectId;
  const follow = () => {
    const s = getState();
    if (s.projectId !== project) {
      project = s.projectId;
      controller.clear();
      originals.clear();
    }
    if (s.busy === busy) return;
    busy = s.busy;
    if (busy) controller.notifyBusy();
    else controller.notifyIdle();
  };

  const toComposer = async (prompts: Prompt[], composer: Composer) => {
    const before = composer.getState().text.trim();
    composer.setText([...prompts.map((p) => p.text), before].filter(Boolean).join("\n\n"));
    for (const p of prompts) {
      for (const im of p.images) await composer.addAttachment(imageFile(im));
      for (const f of p.files) await composer.addAttachment(new File([f.text], f.name, { type: "text/plain" }));
    }
  };
  const take = (item: QueueItemState) => {
    const p = promptFor(item);
    adapter.remove(item.id);
    return p;
  };

  return {
    controller,
    edit(id, composer) {
      const item = [...adapter.steerItems, ...adapter.items].find((i) => i.id === id);
      if (item) void toComposer([take(item)], composer);
    },
    recall(composer) {
      const items = [...adapter.steerItems, ...adapter.items];
      if (!items.length) return;
      void toComposer(items.map(take), composer);
    },
    watch() {
      follow();
      const off = onFactory(follow);
      return () => { off(); };
    },
  };
}

function imageFile(im: PromptImage): File {
  const ext = im.mimeType.split("/")[1] ?? "png";
  return new File([Uint8Array.from(atob(im.data), (c) => c.charCodeAt(0))], im.name ?? `image.${ext}`, { type: im.mimeType });
}
