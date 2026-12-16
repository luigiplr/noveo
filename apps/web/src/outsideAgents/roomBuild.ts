// An agent's build in a shared session (src/collab): the ask goes through the room's queue, as
// the Chat's does (components/factory/chat/runtime.ts), so it waits its turn and may run in the
// owner's tab on the owner's AI. This follows that one ask until it has run, and says where it is.
import { stop } from "@/ui/factory";

/** Queues `prompt` in the room and resolves when it has run: null, or why it couldn't. */
export async function askInRoom(prompt: string, signal: AbortSignal, progress: (message: string) => void): Promise<string | null> {
  const c = await import("@/collab/session");
  const seen = () => { const t = c.getCollab().turns; return [t.running?.ask, ...t.queue].filter((a) => !!a); };
  const before = new Set(seen().map((a) => a.id));
  const why = c.ask(prompt);
  if (why) return why;
  const me = c.getCollab().me?.id;
  let id: string | null = null;
  let said = "";
  return new Promise<string | null>((resolve) => {
    const finish = (out: string | null) => { off(); signal.removeEventListener("abort", cancel); resolve(out); };
    const check = () => {
      const st = c.getCollab();
      if (st.phase !== "live") return finish("The shared session ended before the request ran.");
      const asks = seen();
      id ??= asks.find((a) => !before.has(a.id) && a.by.id === me && a.text === prompt.trim())?.id ?? null;
      if (!id) return;
      const running = st.turns.running?.ask.id === id ? st.turns.running : null;
      const place = st.turns.queue.findIndex((a) => a.id === id);
      if (!running && place < 0) return finish(null);
      const note = running ? `Running in ${running.runner.id === me ? "this tab" : `${running.runner.name}'s tab`}` : `Waiting in the queue, ${place + 1} ahead`;
      if (note !== said) { said = note; progress(note); }
    };
    // Cancelled: a queued ask is taken back; one running here stops, as the Chat's Stop does.
    const cancel = () => {
      const st = c.getCollab();
      if (id && st.turns.queue.some((a) => a.id === id)) c.unask(id);
      else if (id && st.turns.running?.ask.id === id && st.turns.running.runner.id === me) stop();
      finish("Stopped.");
    };
    const off = c.onCollab(check);
    signal.addEventListener("abort", cancel, { once: true });
    check();
  });
}
