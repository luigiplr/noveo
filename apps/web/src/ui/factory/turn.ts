// A Chat turn with the agent: send() runs it (the agent made or kept, the prompt with its
// attachments and mode, the fix-it pass, and the version it leaves), and retry, stop, a new
// chat, /btw, and a turn a reload cut short carrying on.
// The agent (libfx, the MCP SDK, ajv, zod) loads with the first turn, not the page: see send().
import type { AgentUi, TurnPrompt } from "@/agent";
import { clearTodos } from "../todos";
import * as linux from "@/linux";
import { rest } from "@/pilot";
import { modelLabel, problems } from "../settings";
import { newTurn, onModelRetry, retryNote, takeModelTrouble } from "@/modelRetry";
import { kv } from "../kv";
import { agentConfigKey } from "@/agentConfig";
import { costOf, formatUsd } from "../prices";
import { chatMode, setChatMode, setTurnMode } from "../planMode";
import { modeCommand, modeNote, parsePlan, type PlanCardState } from "@/plan";
import { loadInstructions } from "@/projectInstructions";
import { describePick, pickFileName, takePick } from "../selection";
import { dropTurn, prepareResume, turnRecorder, whenReady, type GiveUp } from "../reloadResume";
import { turnModeOf, type Resume } from "../resumeTurn";
import { answerQuestion, askUser, questionOpen } from "./ask";
import { chatAgent, chatKey, dropAgent, metaNow, patchItem, push, toTerminal } from "./conversation";
import { routeOf } from "./modelRoute";
import { adoptNext, changed, show } from "./preview";
import { check, diagnose, navigate } from "./previewCheck";
import { getState, nextId, onFactory, set, type ChatItem, type PromptFile, type PromptImage } from "./store";
import { frameBuffer } from "./frameBuffer";
import { BROWSER_TOOLS, browserArg, doing, explain, thumbnail, troubleText } from "./turnText";
import { takeRestoredNote } from "./versionActions";
import { snapshot } from "./versions";
import { isCli } from "@/harness/catalog";
import { harnessFor, harnessState } from "@/harness/state";

/** Browser screenshots' thumbnails, waiting for their tool_end. */
const shotThumbs: string[] = [];
let agentFull = false;
let agentGuides = "";
let agentServers = "";
let controller: AbortController | undefined;
let recordSteer: ((prompt: TurnPrompt) => void) | null = null;
/** A turn a reload cut short, about to carry on (resumeAfterReload), and the cancel of its wait. */
let pendingResume: Resume | null = null;
let cancelResume: (() => void) | null = null;

/** libfx's supportsJspi, without loading libfx for it. */
const jspi = () => {
  const wasm = WebAssembly as typeof WebAssembly & { Suspending?: unknown; promising?: unknown };
  return typeof wasm.Suspending === "function" && typeof wasm.promising === "function";
};
/** The agent's code, loaded on the first turn (or when the page is idle after boot). */
export const agentModule = () => import("@/agent");

/** Why a turn can't start now, or null. */
function cannotSend(): string | null {
  const s = getState().settings;
  const blocking = problems(s).find((p) => p.level === "error");
  if (!routeOf(s)) return "Paste an AI Gateway key in Settings first.";
  if (blocking) return blocking.text;
  if (!jspi()) return "This browser lacks WebAssembly JSPI; use a recent Chrome.";
  if (!getState().linuxReady) return "Linux is still booting; one moment.";
  if (getState().fxTurn) return "fx is working on a turn. Send once it's done, or stop it in fx.";
  return null;
}

/** The plan card's steps as edited, and whether it was built: kept with its reply in the transcript. */
export function savePlanCard(id: number, card: PlanCardState) {
  patchItem(id, { card });
  void kv.set(chatKey("items"), getState().chat).catch(() => {});
}

/** A plan turn's last reply that parses as a plan becomes the plan card. */
function markPlan(since: number) {
  const reply = getState().chat.slice(since).findLast((c) => c.kind === "agent");
  if (reply?.kind === "agent" && parsePlan(reply.text)) patchItem(reply.id, { plan: true });
}

/** Starts a Chat turn, with images if the user attached some. Returns why it can't, or null. */
export async function send(text: string, images: PromptImage[] = [], files: PromptFile[] = [], from?: { by: { name: string; color: string }; ai?: string }): Promise<string | null> {
  const harness = harnessFor(harnessState(), getState().projectId);
  if (isCli(harness)) return import("@/harness/headless/chat").then((m) => m.sendHeadless(harness, text, images, files, from));
  // A turn a reload cut short, carrying on (resumeAfterReload): its message is shown already.
  const resume = pendingResume;
  pendingResume = null;
  // A question is open: what they type is the answer (to the first question; the card takes several).
  const open = getState().question;
  if (!resume && questionOpen() && open && text.trim()) { answerQuestion(open.questions.map((_, i) => (i === 0 ? text.trim() : ""))); return null; }
  text = text.trim();
  // "/plan <ask>" and "/ask <ask>" switch to that mode and ask.
  const command = resume ? null : modeCommand(text);
  if (command) { setChatMode(command.mode); text = command.ask; }
  if (!resume && ((!text && !images.length && !files.length) || getState().busy)) return null;
  const why = cannotSend();
  if (why) return why;
  const s = getState().settings;
  const route = routeOf(s)!;
  const memoryProjectId = getState().projectId ?? "default";
  // Visual edit: the element picked in the preview goes with the message, as text and a crop.
  const picked = resume ? null : takePick();
  if (picked) {
    files = [...files, { name: pickFileName(picked), text: describePick(picked) }];
    if (picked.image) images = [...images, picked.image];
  }
  if (!resume) {
    chatAgent.beforeCheckpoint = chatAgent.savedCheckpoint;
    push({ kind: "user", id: nextId(), text, ...(images.length ? { images } : {}), ...(files.length ? { files } : {}), ...from });
    // Kept at once: a reload mid-turn still shows what was asked.
    void kv.set(chatKey("items"), getState().chat).catch(() => {});
  }
  // Plan and Ask: the turn looks and answers, with a plan or in words (src/plan.ts); its tools
  // can't change anything. Kept with the turn's journal, so one carried on after a reload stays read-only.
  const mode = resume ? turnModeOf(resume.journal) : chatMode();
  const planning = mode === "plan";
  // The turn's steps as they happen, so a reload can carry it on (src/ui/reloadResume.ts).
  const rec = turnRecorder(getState().projectId ?? "default", () => kv.set(chatKey("items"), getState().chat), resume?.journal, resume ? () => set({ turnNote: null }) : undefined, mode);
  recordSteer = rec.steer;
  set({ busy: true, activity: "thinking", turnStartedAt: Date.now() });
  // The agent cursor appears only for actions on the page (pilot.ts); thinking and file
  // work show in the activity line instead.
  if (getState().viewing !== null) { set({ viewing: null }); void show(); }

  let reply: number | null = null;
  let thought: number | null = null;
  // Deltas after an item's first are applied once per frame (./frameBuffer.ts), to the item
  // they arrived for; every switch to another item flushes first.
  const thoughtText = frameBuffer((delta) => {
    const id = thought;
    if (id !== null) set((st) => ({ chat: st.chat.map((c) => (c.id === id && c.kind === "thought" ? { ...c, text: c.text + delta } : c)) }));
  });
  const replyText = frameBuffer((delta) => {
    const id = reply;
    if (id === null) return;
    // A plan shows as its card while it streams, once its first step is in.
    const card = (c: { plan?: boolean }, text: string) => planning && !c.plan && /\[[ xX]\]/.test(text) && !!parsePlan(text);
    set((st) => ({ chat: st.chat.map((c) => (c.id === id && c.kind === "agent" ? { ...c, text: c.text + delta, ...(card(c, c.text + delta) ? { plan: true } : {}) } : c)) }));
  });
  const endReply = () => {
    replyText.flush();
    reply = null;
  };
  const endThought = () => {
    replyText.flush();
    thoughtText.flush();
    if (thought !== null) patchItem(thought, { endedAt: Date.now() });
    thought = null;
  };
  /** Files the agent wrote this round; data-only writes need no compiler or preview checks. */
  const writes = new Set<string>();
  let writeRevision = 0;
  let failedCheckRevision = -1;
  const tools = new Map<string, number>();
  const ui: AgentUi = rec.wrap({
    reasoning(delta) {
      endReply();
      if (thought === null) {
        thought = nextId();
        push({ kind: "thought", id: thought, text: delta, startedAt: Date.now() });
      } else {
        thoughtText.add(delta);
      }
    },
    text(delta) {
      endThought();
      if (reply === null) {
        reply = nextId();
        push({ kind: "agent", id: reply, text: delta });
      } else {
        replyText.add(delta);
      }
    },
    toolStart(callId, name, input) {
      endReply();
      endThought();
      const i = (input ?? {}) as Record<string, unknown>;
      const d = doing(name, i);
      if (d) {
        set({ activity: d });
      } else if (BROWSER_TOOLS.has(name)) {
        set({ activity: name === "get_window_state" ? "looking at the page" : name.replace(/_/g, " ") });
      }
      const arg = BROWSER_TOOLS.has(name) ? browserArg(name, i) : String(i.path ?? i.command ?? "");
      const id = nextId();
      tools.set(callId, id);
      // write_file's content can be long: the transcript keeps a bounded copy of the input.
      const kept = Object.fromEntries(Object.entries(i).map(([k, v]) => [k, typeof v === "string" && v.length > 6000 ? v.slice(0, 6000) + "\n…" : v]));
      push({ kind: "tool", id, callId, name, arg, state: "run", input: kept });
    },
    toolEnd(callId, name, isError, content) {
      const id = tools.get(callId);
      const image = name === "get_window_state" ? shotThumbs.shift() : undefined;
      if (id) patchItem(id, { state: isError ? "error" : "done", detail: content?.slice(0, 4000), ...(image ? { image } : {}) });
      // next dev may have come up meanwhile (restart-next after a crash): take it on.
      if (name === "run" && !getState().turboReady) void adoptNext();
    },
    changed(path) { writes.add(path); writeRevision++; failedCheckRevision = -1; changed(); },
    async check(path) {
      const revision = writeRevision;
      failedCheckRevision = -1;
      const result = await check(path);
      // Only a failed check of the current files needs the automatic fix-it pass. A clean check
      // already did that work; a turn that didn't need a check shouldn't pay for another one.
      if (revision === writeRevision && (/BUILD FAILED|not built yet|answered 5\d\d/i.test(result) || /(?:^|\n)(?:SERVER\/BUILD ERRORS|DEV OVERLAY|RUNTIME ERRORS)/.test(result))) failedCheckRevision = revision;
      return result;
    },
    navigate,
    ask: askUser,
    diagnose: () => diagnose().then(async (d) => (await import("@/diagnostics")).formatDiagnostics(d)),
    captureViews: async () => (await import("../views")).captureViews(),
    audit: async () => (await import("../audit")).auditPage(),
    background(text) {
      push({ kind: "meta", id: nextId(), text, tone: "muted" });
      void kv.set(chatKey("items"), getState().chat).catch(() => {});
    },
    subagent(callId, step) {
      const id = tools.get(callId);
      if (!id) return;
      set((st) => ({
        chat: st.chat.map((c) => {
          if (c.id !== id || c.kind !== "tool") return c;
          const steps = [...(c.steps ?? [])];
          const at = steps.findIndex((x) => x.id === step.id);
          if (at >= 0) steps[at] = { ...steps[at]!, state: step.state };
          else steps.push(step);
          return { ...c, steps: steps.slice(-60) };
        }),
      }));
    },
    async screenshot(img) {
      const thumb = await thumbnail(img.data, img.mimeType);
      if (thumb) shotThumbs.push(thumb);
    },
  });

  // The prompt says what the panel runs: all of Next.js once Turbopack is up.
  if (chatAgent.pair && agentFull !== getState().turboReady) chatAgent.pair = undefined;
  agentFull = getState().turboReady;
  // Settings → Agent changed the guides that are on, the prompt, the tools or the MCP servers, or a backend was connected: a new agent gets them (and the conversation).
  // The project's kind picks the prompt and the guides (src/targets.ts): another kind, another agent.
  // Before Linux has opened the project, its kind is in the saved list.
  const kind = getState().linuxReady ? linux.devKind() : ((await import("@/projects").then((m) => m.readList()).catch(() => [])).find((p) => p.id === getState().projectId)?.kind ?? "next");
  // Its docs servers are connected by default, before the servers' signature below (src/mcp/kindConnections.ts).
  await import("@/mcp/kindConnections").then((m) => m.connectKindDefaults(kind)).catch(() => {});
  // search_docs looks in this kind's docs (src/mcp/docsSearch.ts).
  void import("@/mcp/docsSearch").then((m) => m.setDocsKind(kind));
  const guides = `${kind}\0${await import("@/skillsCatalog").then((m) => m.guidesPrompt(kind))}\0${await agentConfigKey()}\0${await loadInstructions(getState().projectId ?? "default")}\0${await import("@/backend/connect").then((m) => m.backendPrompt()).catch(() => "")}\0${await import("@/host").then((m) => m.hostSignature()).catch(() => "offline")}\0${await import("@/agentMemory/store").then((m) => m.memoryAgentKey()).catch(() => "off")}`;
  const servers = `${await import("@/mcp/userServers").then((m) => m.serversSignature()).catch(() => "")}\0${await import("@/plugins/agentTools").then((m) => m.pluginsSignature()).catch(() => "")}`;
  if (chatAgent.pair && (agentGuides !== guides || agentServers !== servers)) dropAgent();
  agentGuides = guides;
  agentServers = servers;
  const { makeAgent, runTurn, askSmall } = await agentModule();
  // A turn carrying on after a reload starts from the conversation with its steps so far in it.
  if (resume) dropAgent();
  chatAgent.pair ??= await makeAgent(route, s.model.trim(), ui, getState().turboReady, resume ? resume.checkpoint : chatAgent.savedCheckpoint, kind, s.effort, memoryProjectId);
  // This turn's agent, even if agentPair is reset meanwhile (the relay check, a settings change).
  let pair = chatAgent.pair;
  controller = new AbortController();
  shotThumbs.length = 0;
  newTurn();
  // The status line: a small model says now and then what the turn is doing (src/ui/turnStatus.ts).
  const asked = getState().chat.findLastIndex((c) => c.kind === "user");
  const stopStatus = await import("../turnStatus").then((m) => m.watchTurn(route, s, () => getState().chat.slice(Math.max(0, asked)))).catch(() => () => {});
  const t0 = performance.now();
  // "/<command> <arguments>" for an installed package's prompt: the agent gets the prompt itself (src/plugins/prompts.ts).
  const packagePrompt = !resume && text.startsWith("/") ? await import("@/plugins/prompts").then((m) => m.expandPromptCommand(text)).catch(() => null) : null;
  // Relevant long-term memories travel with this request only; search and storage stay local.
  const recalled = resume ? "" : await import("@/agentMemory/recall").then((m) => m.memoryPrompt(memoryProjectId, text)).catch(() => "");
  // Attached files go along as text, each in its own fenced block.
  // What Claude Code, Codex, OpenCode or pi did since fx's last turn (src/harness/handoff.ts).
  const handoff = resume ? "" : await import("@/harness/handoff").then((m) => m.fxHandoff(memoryProjectId)).catch(() => "");
  const withFiles = [resume ? "" : takeRestoredNote(), resume ? "" : modeNote(mode), recalled, packagePrompt ?? text, ...files.map((f) => `${f.name}:\n\`\`\`\n${f.text}\n\`\`\``), handoff].filter(Boolean).join("\n\n");
  const prompt = resume ? resume.prompt : images.length
    ? [...(withFiles ? [{ type: "text" as const, text: withFiles }] : []), ...images.map((im) => ({ type: "image" as const, data: im.data, mimeType: im.mimeType }))]
    : withFiles;
  const done = (r: Awaited<ReturnType<typeof runTurn>>, since: number) => {
    endThought();
    const secs = ((performance.now() - since) / 1000).toFixed(1);
    const cost = costOf(r.usage, s.model, s.preset) ?? undefined;
    const usage = cost ? ` · ${formatUsd(cost)}` : "";
    const err = r.error ? JSON.stringify(r.error) : "";
    const label = r.stopReason === "end_turn" ? "Done" : r.stopReason === "max_model_turns" ? "Step limit reached" : r.stopReason === "max_output_tokens" ? "Output limit reached" : r.stopReason === "cancelled" ? "Stopped" : r.stopReason;
    push({ kind: "meta", id: nextId(), text: `${label} in ${secs} s · ${modelLabel(s.model)}${usage}`, tone: "muted", ...(cost ? { cost } : {}), usage: r.usage });
    const trouble = takeModelTrouble();
    if (trouble || err) push({ kind: "meta", id: nextId(), text: trouble ? troubleText(trouble, s) : explain(err, s), tone: "error" });
    else if (r.stopReason === "max_model_turns" || r.stopReason === "max_output_tokens") push({ kind: "meta", id: nextId(), text: "Send “continue” to pick up from here.", tone: "error" });
  };
  const since = getState().chat.length;
  try {
    setTurnMode(mode);
    let r = await runTurn(pair.session(), rec.turn(prompt), ui, controller.signal);
    // A custom provider can reject an optional effort level only when its first turn starts.
    // Nothing ran: rebuild once without it and replay from before the prompt.
    if (r.error?.code === "LIBFX_MODEL_UNSUPPORTED_EFFORT" && s.effort && getState().chat.length === since) {
      dropAgent();
      chatAgent.pair = pair = await makeAgent(route, s.model.trim(), ui, getState().turboReady, resume ? resume.checkpoint : chatAgent.savedCheckpoint, kind, undefined, memoryProjectId);
      r = await runTurn(pair.session(), rec.turn(prompt), ui, controller.signal);
    }
    // libfx refused the saved conversation before doing anything: carry on from its finished
    // turns, then from none, rather than fail every turn from now on (src/ui/journalRepair.ts).
    if (r.error && getState().chat.length === since) {
      const repair = await import("../journalRepair");
      if (repair.isJournalError(r.error)) {
        for (const cp of await repair.fallbacks(resume ? resume.checkpoint : chatAgent.savedCheckpoint, metaNow())) {
          console.warn("[factory] the saved conversation was refused; starting from", cp ? "its finished turns" : "a fresh one");
          dropAgent();
          chatAgent.savedCheckpoint = cp;
          chatAgent.pair = pair = await makeAgent(route, s.model.trim(), ui, getState().turboReady, cp, kind, s.effort, memoryProjectId);
          r = await runTurn(pair.session(), rec.turn(prompt), ui, controller.signal);
          if (!r.error || !repair.isJournalError(r.error) || getState().chat.length !== since) break;
        }
      }
    }
    setTurnMode("build");
    done(r, t0);
    if (planning) markPlan(since);
    // The fix-it pass: a turn that wrote files is checked once, and its errors go back to the
    // agent for a bounded follow-up (FIX_ROUNDS), never in an open loop.
    const { FIX_ROUNDS, errorsOf, fixPrompt, writesNeedDiagnostics } = await import("@/diagnostics");
    performance.mark("factory:verification", { detail: { writeRevision, failedCheckRevision, writes: [...writes] } });
    const needsDiagnostics = () => writesNeedDiagnostics(writes) && failedCheckRevision === writeRevision;
    for (let round = 0; round < FIX_ROUNDS && needsDiagnostics() && r.stopReason === "end_turn" && !controller.signal.aborted; round++) {
      writes.clear();
      set({ activity: "checking for problems" });
      performance.mark("factory:diagnostics:start");
      const d = await diagnose().catch(() => null);
      performance.measure("factory:diagnostics", "factory:diagnostics:start");
      const errors = d ? errorsOf(d).length : 0;
      if (!d || !errors || controller.signal.aborted) break;
      push({ kind: "meta", id: nextId(), text: `Found ${errors} problem${errors === 1 ? "" : "s"}. Fixing ${errors === 1 ? "it" : "them"}.`, tone: "muted" });
      const t1 = performance.now();
      r = await runTurn(pair.session(), rec.turn(fixPrompt(d)), ui, controller.signal);
      done(r, t1);
    }
  } catch (err) {
    const trouble = takeModelTrouble();
    push({ kind: "meta", id: nextId(), text: trouble ? troubleText(trouble, s) : explain(err instanceof Error ? err.message : String(err), s), tone: "error" });
  } finally {
    recordSteer = null;
    endThought();
    stopStatus();
    setTurnMode("build");
    set({ turnNote: null });
    try {
      // Kept in fx's session, the project's conversation (toTerminal below).
      performance.mark("factory:checkpoint:start");
      chatAgent.savedCheckpoint = await pair.session().checkpoint();
      performance.measure("factory:checkpoint", "factory:checkpoint:start");
    } catch (e) {
      console.warn("[factory] could not save the chat session", e);
    }
    performance.mark("factory:journal:start");
    await rec.end();
    performance.measure("factory:journal", "factory:journal:start");
    performance.mark("factory:conversation:start");
    await toTerminal();
    performance.measure("factory:conversation", "factory:conversation:start");
    void import("@/plugins/hooks").then((h) => h.notifyHook("turn:end", { projectId: getState().projectId ?? "default" }));

    // The transcript as it renders, with no tool still spinning.
    void kv.set(chatKey("items"), getState().chat.map((c) => (c.kind === "tool" && c.state === "run" ? { ...c, state: "error" } : c)));
    set({ busy: false, activity: "", turnStartedAt: null });
    rest();
    performance.mark("factory:final-preview:start");
    await show();
    performance.measure("factory:final-preview", "factory:final-preview:start");
    performance.mark("factory:snapshot:start");
    const commit = await snapshot(text, lastReply());
    performance.measure("factory:snapshot", "factory:snapshot:start");
    set((st) => ({ filesRev: st.filesRev + 1 }));
    // A turn that changed files is a checkpoint in the History panel, and its last line in the chat can go back to it.
    if (commit) {
      const turn = getState().chat.slice(getState().chat.findLastIndex((c) => c.kind === "user") + 1).reverse();
      const meta = turn.find((c) => c.kind === "meta" && c.tone !== "error") ?? turn.find((c) => c.kind === "meta");
      if (meta && meta.kind === "meta") { patchItem(meta.id, { checkpoint: commit.sha }); void kv.set(chatKey("items"), getState().chat).catch(() => {}); }
      void (await import("../checkpoints")).checkpointTurn(getState().projectId ?? "default", commit.sha, text);
    }
    // A bounded background pass may merge overlapping memories; it never holds up this reply.
    void import("@/agentMemory/dream").then((m) => m.dreamMemories(memoryProjectId, (instructions, prompt) => askSmall(route, s.model.trim(), instructions, prompt), true)).catch((e) => console.warn("[memory] cleanup failed", e));
  }
  return null;
}

/** The agent's last words in the newest turn (its summary), for the turn's commit. */
function lastReply(): string {
  for (const c of getState().chat.toReversed()) {
    if (c.kind === "user") return "";
    if (c.kind === "agent" && c.text.trim()) return c.text;
  }
  return "";
}

// A model request waiting to be tried again says so in the turn's status line.
onModelRetry((w) => set({ turnNote: w ? retryNote(w) : null }));

/** Joins an instruction to the active fx turn. Images stay queued: fx cannot join those mid-turn. */
export async function steerTurn(text: string, images: PromptImage[] = [], files: PromptFile[] = [], from?: { by: { name: string; color: string }; ai?: string }): Promise<string | null> {
  if (!getState().busy || !chatAgent.pair) return send(text, images, files, from);
  if (images.length) return "Images can't join a running turn. Queue them instead.";
  text = text.trim();
  const withFiles = [text, ...files.map((f) => `${f.name}:\n\`\`\`\n${f.text}\n\`\`\``)].filter(Boolean).join("\n\n");
  if (!withFiles) return null;
  push({ kind: "user", id: nextId(), text, ...(files.length ? { files } : {}), ...from });
  void kv.set(chatKey("items"), getState().chat).catch(() => {});
  recordSteer?.(withFiles);
  try {
    await chatAgent.pair.session().steer(withFiles);
    return null;
  } catch (e) {
    const why = explain(e instanceof Error ? e.message : String(e), getState().settings);
    push({ kind: "meta", id: nextId(), text: why, tone: "error" });
    return why;
  }
}

export const stop = () => {
  cancelResume?.();
  controller?.abort();
  const harness = harnessFor(harnessState(), getState().projectId);
  if (isCli(harness)) void import("@/harness/headless/chat").then((m) => m.stopHeadless(harness));
};

/** A new conversation in this project: the agent forgets the old one; the app's files stay. */
export async function newChat() {
  const harness = harnessFor(harnessState(), getState().projectId);
  if (isCli(harness)) {
    await import("@/harness/headless/chat").then((m) => m.resetHeadless(harness));
    clearTodos();
    return;
  }
  stop();
  dropAgent();
  chatAgent.savedCheckpoint = chatAgent.beforeCheckpoint = undefined;
  set({ chat: [] });
  clearTodos();
  await Promise.all([kv.del(chatKey("items")), kv.del(chatKey("drawn"))]).catch(() => {});
  await toTerminal();
}

/**
 * /btw: a side question about the conversation, answered with no tools by a model call of its
 * own. It can run while a turn does, and nothing of it joins the conversation or the terminal.
 */
export async function askBtw(question: string, onText: (text: string) => void, signal?: AbortSignal): Promise<string> {
  const why = cannotSend();
  if (why) throw new Error(why);
  const s = getState().settings;
  const working = getState().busy ? [...getState().chat].reverse().find((c) => c.kind === "user") : undefined;
  const q = working && working.kind === "user" ? `(The agent is working on this right now: "${working.text.slice(0, 500)}")\n\n${question}` : question;
  const { askAside } = await agentModule();
  return askAside(routeOf(s)!, s.model.trim(), chatAgent.savedCheckpoint, q, onText, signal);
}


/**
 * Runs the last turn again from the conversation as it was before it: retry (the same
 * prompt) or edit-and-resend (`text` and `images` replace it). The app's files stay as the
 * last turn left them. Returns why it can't, or null.
 */
export async function redoLast(text?: string, images?: PromptImage[], files?: PromptFile[]): Promise<string | null> {
  const harness = harnessFor(harnessState(), getState().projectId);
  if (isCli(harness)) {
    if (text !== undefined) return send(text, images, files);
    return "Retry isn’t available in the headless preview yet. Send the prompt again instead.";
  }
  if (getState().busy) return null;
  const at = getState().chat.findLastIndex((c) => c.kind === "user");
  if (at < 0) return null;
  const why = cannotSend();
  if (why) return why;
  const last = getState().chat[at] as Extract<ChatItem, { kind: "user" }>;
  chatAgent.savedCheckpoint = chatAgent.beforeCheckpoint;
  dropAgent();
  set((s) => ({ chat: s.chat.slice(0, at) }));
  return send(text ?? last.text, images ?? last.images ?? [], files ?? last.files ?? []);
}


/**
 * A turn a reload cut short carries on from where it was, once this tab has Linux and the
 * project and a model is ready: its steps so far go back into the conversation, and the agent
 * is told to continue (src/ui/resumeTurn.ts). It shows as running meanwhile, and Stop stops it.
 */
export function resumeAfterReload(project: string, asked: Extract<ChatItem, { kind: "user" }>) {
  const here = () => (getState().projectId ?? "default") === project;
  const end = (why: GiveUp | "spent") => {
    cancelResume = null;
    pendingResume = null;
    // Linux failed, or another project opened instead: the turn can still carry on next time.
    if (why !== "failed") void dropTurn(project);
    set({ busy: false, activity: "", turnStartedAt: null, turnNote: null });
    if (!here()) return;
    push({ kind: "meta", id: nextId(), text: why === "stopped" ? "Stopped." : "Stopped by a reload.", tone: "muted" });
    void kv.set(chatKey("items"), getState().chat).catch(() => {});
  };
  cancelResume?.();
  set({ busy: true, activity: "", turnStartedAt: Date.now(), turnNote: "Picking up where it left off" });
  cancelResume = whenReady({
    project,
    ready: () => here() && getState().linuxReady,
    failed: () => !here() || getState().phase === "error",
    blocked: cannotSend,
    subscribe: onFactory,
    giveUp: end,
    async run() {
      cancelResume = null;
      const r = await prepareResume(project, chatAgent.beforeCheckpoint, asked, getState().settings.model.trim()).catch(() => null);
      if (!r || !here()) return end("spent");
      pendingResume = r;
      try { if (await send(asked.text)) end("blocked"); } catch (e) { console.warn("[factory] could not carry the turn on", e); end("failed"); }
    },
  });
}
