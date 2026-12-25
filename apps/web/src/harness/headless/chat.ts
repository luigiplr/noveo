// Noveo's chat over the real headless CLIs. One native process runs per turn, so provider
// credentials are refreshed at launch and the CLI's own --continue/resume carries the session.
// The terminal harness (HarnessPane) remains another view onto those same native sessions.
import { getState, nextId, seenIds, set, type ChatItem, type PromptFile, type PromptImage } from "@/ui/factory/store";
import { kv } from "@/ui/kv";
import { APP_DIR, spawnProgram } from "@/linux";
import { CLIS, connectName, type CliId } from "../catalog";
import { harnessState } from "../state";
import { cliBin, ensureTools, prepareCli } from "../install";
import { launchFor, routeFor, sealOrHold, startModel } from "../launch";
import { adapterFor, headlessCommand, type HeadlessEvent } from "./adapters";
import { countProjectStarted, isFirstMessage } from "@/projectCount";

const keyOf = (project: string, id: CliId) => `harness.chat.${project}.${id}`;
type Session = { started: boolean; generation: number; running?: { close: () => void } };
const sessions = new Map<string, Session>();
let visibleKey = "";

const sessionOf = (key: string) => {
  let session = sessions.get(key);
  if (!session) { session = { started: false, generation: 0 }; sessions.set(key, session); }
  return session;
};

/** No headless process follows the user to another project or harness. */
export function stopOtherHeadless(except = "") {
  for (const [key, session] of sessions) if (key !== except) {
    session.generation++;
    session.running?.close();
  }
}

/** The selected CLI's transcript, kept separately from fx's conversation. */
export async function loadHeadlessChat(id: CliId, project: string | null): Promise<void> {
  const key = keyOf(project ?? "default", id);
  stopOtherHeadless(key);
  const items = await kv.get<ChatItem[]>(key).catch(() => undefined) ?? [];
  sessionOf(key).started ||= items.some((item) => item.kind === "user");
  visibleKey = key;
  seenIds(items.map((item) => item.id));
  set({ chat: items, chatReady: true, busy: false, activity: "", turnStartedAt: null, turnNote: null });
}

function persist(key: string) {
  const items = getState().chat;
  void kv.set(key, items).catch(() => {});
}

/** A small transcript writer shared by every protocol adapter. */
function transcript(key: string, generation: number) {
  let reply: number | null = null;
  let thought: number | null = null;
  const tools = new Map<string, number>();
  const write = (fn: () => void) => { if (visibleKey === key && sessionOf(key).generation === generation) fn(); };
  return {
    event(event: HeadlessEvent) {
      write(() => {
        if (event.kind === "text") {
          if (thought !== null) { set((s) => ({ chat: s.chat.map((item) => item.id === thought && item.kind === "thought" ? { ...item, endedAt: Date.now() } : item) })); thought = null; }
          if (reply === null) { reply = nextId(); set((s) => ({ chat: [...s.chat, { kind: "agent", id: reply!, text: event.delta }] })); }
          else set((s) => ({ chat: s.chat.map((item) => item.id === reply && item.kind === "agent" ? { ...item, text: item.text + event.delta } : item) }));
          return;
        }
        if (event.kind === "thinking") {
          if (thought === null) { thought = nextId(); set((s) => ({ chat: [...s.chat, { kind: "thought", id: thought!, text: event.delta, startedAt: Date.now() }] })); }
          else set((s) => ({ chat: s.chat.map((item) => item.id === thought && item.kind === "thought" ? { ...item, text: item.text + event.delta } : item) }));
          return;
        }
        if (event.kind === "tool") {
          const existing = tools.get(event.callId);
          if (existing === undefined) {
            const id = nextId();
            tools.set(event.callId, id);
            set((s) => ({ chat: [...s.chat, { kind: "tool", id, callId: event.callId, name: event.name, arg: JSON.stringify(event.input), input: event.input, state: event.state, ...(event.detail ? { detail: event.detail } : {}) }] }));
          } else set((s) => ({ chat: s.chat.map((item) => item.id === existing && item.kind === "tool" ? { ...item, name: event.name, arg: JSON.stringify(event.input), input: event.input, state: event.state, ...(event.detail ? { detail: event.detail } : {}) } : item) }));
        }
      });
    },
    finish() {
      write(() => {
        if (thought !== null) set((s) => ({ chat: s.chat.map((item) => item.id === thought && item.kind === "thought" ? { ...item, endedAt: Date.now() } : item) }));
        for (const id of tools.values()) set((s) => ({ chat: s.chat.map((item) => item.id === id && item.kind === "tool" && item.state === "run" ? { ...item, state: "done" } : item) }));
      });
    },
  };
}

/** Stop only the selected CLI's headless turn; native terminal sessions are untouched. */
export function stopHeadless(id: CliId) {
  const session = sessions.get(keyOf(getState().projectId ?? "default", id));
  session?.running?.close();
}

/** A fresh native conversation and chat transcript, without touching the project's files. */
export async function resetHeadless(id: CliId) {
  stopHeadless(id);
  if (id === "pi") await import("../worker/piWebContainerProcess").then((m) => m.resetPiWebContainer());
  const key = keyOf(getState().projectId ?? "default", id);
  sessionOf(key).started = false;
  sessionOf(key).generation++;
  visibleKey = key;
  set({ chat: [], busy: false, activity: "", turnStartedAt: null });
  await kv.del(key).catch(() => {});
}

const promptWithFiles = (text: string, files: PromptFile[]) => text + files.map((file) =>
  `\n\n<attached-file name=${JSON.stringify(file.name)}>\n${file.text}\n</attached-file>`).join("");

/** Run one real CLI turn and stream its JSON events into Noveo's chat. */
export async function sendHeadless(
  id: CliId,
  text: string,
  images: PromptImage[] = [],
  files: PromptFile[] = [],
  from?: { by: { name: string; color: string }; ai?: string },
): Promise<string | null> {
  const project = getState().projectId ?? "default";
  const key = keyOf(project, id);
  if (visibleKey !== key) await loadHeadlessChat(id, project);
  if (getState().busy) return null;
  text = text.trim();
  if (!text && !images.length && !files.length) return null;
  if (images.length) return `${CLIS[id].name} image attachments aren't supported in this preview yet.`;
  if (!routeFor(id)) return `Connect ${connectName(id)} or a gateway in Settings first.`;
  if (!getState().linuxReady) return "Linux is still booting; one moment.";
  if (id !== "pi" && !harnessState().installed[id]) return `Download ${CLIS[id].name} from its native terminal tab first.`;

  const session = sessionOf(key);
  const generation = ++session.generation;
  visibleKey = key;
  if (isFirstMessage(getState())) countProjectStarted();
  set((s) => ({ chat: [...s.chat, { kind: "user", id: nextId(), text, ...(files.length ? { files } : {}), ...from }], busy: true, activity: "thinking", turnStartedAt: Date.now(), turnNote: null }));
  persist(key);
  const turn = transcript(key, generation);
  const adapter = adapterFor(id);
  let stopped = false;
  let failure = "";
  const diagnostics: string[] = [];

  try {
    const prepared = id === "pi" ? Promise.resolve() : prepareCli(id);
    const route = routeFor(id)!;
    let launch = await launchFor(id, route, startModel(id));
    launch = await import("../mcpServers").then((m) => m.withMcpServers(id, launch));
    if (id !== "pi") void ensureTools(id).catch(() => {});
    await prepared;
    // pi runs in a WebContainer, not Linux: its keys never reach the guest. The others' go in sealed (../launch.ts).
    if (id !== "pi") launch = await sealOrHold(launch);
    const args = headlessCommand(id, launch.args, promptWithFiles(text, files), session.started);
    const process = id === "pi"
      ? await import("../worker/piWebContainerProcess").then((m) => m.spawnPiWebContainer({ args, env: launch.env, providers: launch.providers, prompt: promptWithFiles(text, files), resume: session.started }))
      : await spawnProgram(cliBin(CLIS[id]), args, { cwd: APP_DIR, env: { ...CLIS[id].env, ...launch.env } });
    session.running = process;
    session.started = true;

    const reader = process.output.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const lines = (chunk: string, final = false) => {
      buffer += chunk;
      const parts = buffer.split("\n");
      buffer = final ? "" : parts.pop() ?? "";
      for (const raw of parts) {
        const line = raw.replace(/\r$/, "");
        if (!line.trim()) continue;
        try {
          const record = JSON.parse(line) as Record<string, unknown>;
          for (const event of adapter.event(record)) {
            if (event.kind === "done") { if (event.error) failure = event.error; }
            else turn.event(event);
          }
        } catch {
          const plain = line.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").trim();
          if (plain) diagnostics.push(plain);
        }
      }
    };
    for (;;) {
      const { value, done } = await reader.read().catch(() => ({ value: undefined, done: true }));
      if (done) break;
      if (value) lines(decoder.decode(value, { stream: true }));
    }
    lines(decoder.decode(), true);
    const end = await process.ended;
    const code = end.type === "exit" ? end.code : end.type === "closed" ? 0 : 1;
    stopped = end.type === "closed";
    if (code !== 0 && !failure) failure = diagnostics.at(-1) || `${CLIS[id].name} exited with code ${code}.`;
    if (stopped && !failure) failure = "Stopped.";
    if (session.generation === generation) session.running = undefined;
  } catch (error) {
    if (session.generation === generation) session.running = undefined;
    failure = (error as Error)?.message ?? String(error);
  }

  turn.finish();
  if (visibleKey === key) {
    if (failure) set((s) => ({ chat: [...s.chat, { kind: "meta", id: nextId(), text: failure, tone: stopped ? "muted" : "error" }] }));
    set({ busy: false, activity: "", turnStartedAt: null, turnNote: null });
    persist(key);
  }
  return null;
}
