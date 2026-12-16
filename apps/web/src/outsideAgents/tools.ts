// What each tool an agent on this computer calls does in the tab (src/outsideAgents/bridge.ts
// hands them over). Each one is the page's own function: the project list and switcher, a Chat
// turn sent as if typed (the person sees it, and Stop stops it), git's record of the turn, the
// preview's address, and the agent's own publish with its approval card. The rest of the set
// (the chat, files, the terminal, versions, the model) is in ./moreTools.ts.
import { getState, onFactory, openProject, renameProject, send, stop } from "@/ui/factory";
import { projectKinds } from "@/kinds";
import { readFile } from "@/linux";
import { AGENT_SENDER, buildResult, previewUrl, readablePath, str, type AgentCall } from "./protocol";

/** What a tool gives back: text for the agent, or why it couldn't. */
export type Outcome = { ok: true; result: string } | { ok: false; error: string };
const ok = (result: string): Outcome => ({ ok: true, result });
const no = (error: string): Outcome => ({ ok: false, error });

const MAX_READ = 256 * 1024;
const WRITES = new Set(["write_file", "edit_file", "delete_file", "move_file"]);

function projects() {
  const s = getState();
  return s.projects.map((p) => ({ id: p.id, name: p.name, kind: p.kind ?? "next", open: p.id === s.projectId, inAnotherTab: p.elsewhere }));
}

function openNow(): string {
  const s = getState();
  const p = s.projects.find((x) => x.id === s.projectId);
  return JSON.stringify({ id: s.projectId, name: p?.name ?? null, kind: p?.kind ?? "next", preview: previewUrl(location.origin, s.lane, "/") }, null, 2);
}

const busyWhy = () => getState().busy || getState().fxTurn ? "Noveo's agent is busy with another turn. Try again once it's done." : null;

async function open(id: string): Promise<string | null> {
  if (!getState().projects.some((p) => p.id === id)) return `There's no project ${id}. Call list_projects for the ids.`;
  if (getState().projects.find((p) => p.id === id)?.elsewhere) return "That project is open in another tab. Open it there, or pick another.";
  await openProject(id);
  return getState().projectId === id ? null : getState().notice ?? "Couldn't open that project.";
}

/** Resolves once no turn runs, or when `signal` aborts. */
function idle(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => { off(); signal.removeEventListener("abort", done); resolve(); };
    const off = onFactory(() => { if (!getState().busy && !getState().fxTurn) done(); });
    signal.addEventListener("abort", done);
    if (!getState().busy && !getState().fxTurn) done();
  });
}

async function build(call: AgentCall, signal: AbortSignal, progress: (message: string) => void): Promise<Outcome> {
  const prompt = str(call.args, "prompt");
  if (!prompt) return no("Pass a prompt: what to build or change.");
  const project = str(call.args, "project", 100);
  // In a shared session the ask waits its turn in the room's queue, as the Chat's would.
  if ((await import("@/collab/session")).live()) {
    if (project && project !== getState().projectId) return no("This tab is in a shared session: leave it before opening another project.");
    const why = await (await import("./roomBuild")).askInRoom(prompt, signal, progress);
    if (why) return no(why);
    return ok(await summarize(prompt, signal));
  }
  if (busyWhy()) return no(busyWhy()!);
  if (project && project !== getState().projectId) {
    const why = await open(project);
    if (why) return no(why);
  }
  // Stop in the tab (or the agent cancelling) stops the turn, as the Chat's Stop does.
  const halt = () => stop();
  signal.addEventListener("abort", halt);
  let said = "";
  const off = onFactory(() => {
    const s = getState();
    const doing = s.turnNote || s.activity;
    if (s.busy && doing && doing !== said) { said = doing; progress(doing); }
  });
  try {
    const why = await send(prompt, [], [], { by: { name: call.caller, color: AGENT_SENDER } });
    if (why) return no(why);
    await idle(signal);
  } finally {
    off();
    signal.removeEventListener("abort", halt);
  }
  return ok(await summarize(prompt, signal));
}

/** What a finished build says: the agent's summary, the files it changed, the preview, any trouble. */
async function summarize(prompt: string, signal: AbortSignal): Promise<string> {
  const chat = getState().chat;
  const asked = chat.findLastIndex((c) => c.kind === "user" && c.text === prompt);
  const turn = asked >= 0 ? chat.slice(asked + 1) : [];
  const summary = turn.findLast((c) => c.kind === "agent" && c.text.trim());
  const metas = turn.filter((c) => c.kind === "meta");
  const commit = metas.findLast((c) => c.kind === "meta" && c.checkpoint);
  let files: string[] = [];
  if (commit?.kind === "meta" && commit.checkpoint) {
    files = await import("@/ui/history").then((h) => h.changesIn(commit.checkpoint!)).then((c) => c.map((x) => x.path)).catch(() => []);
  }
  // No commit to read (no git here, or a CLI harness): the files its tools wrote.
  if (!files.length) files = [...new Set(turn.flatMap((c) => (c.kind === "tool" && WRITES.has(c.name) && c.state === "done" && c.arg ? [c.arg] : [])))];
  return buildResult({
    summary: summary?.kind === "agent" ? summary.text : "",
    files,
    preview: previewUrl(location.origin, getState().lane, "/"),
    problems: metas.flatMap((c) => (c.kind === "meta" && c.tone === "error" ? [c.text] : [])),
    stopped: signal.aborted || metas.some((c) => c.kind === "meta" && c.text.startsWith("Stopped")),
  });
}

/** Runs one call. `signal` aborts when the agent cancels or the person presses Stop. */
export async function runTool(call: AgentCall, signal: AbortSignal, progress: (message: string) => void): Promise<Outcome> {
  const { args } = call;
  switch (call.tool) {
    case "list_projects":
      return ok(JSON.stringify({ projects: projects(), kinds: projectKinds.ids() }, null, 2));
    case "open_project": {
      if (busyWhy()) return no(busyWhy()!);
      const id = str(args, "id", 100);
      if (id) {
        const why = await open(id);
        return why ? no(why) : ok(openNow());
      }
      const kind = str(args, "kind", 40) ?? "next";
      if (!projectKinds.has(kind)) return no(`There's no ${kind} stack. Choose one of: ${projectKinds.ids().join(", ")}.`);
      const { createProjectOfKind } = await import("@/ui/projectOfKind");
      const made = await createProjectOfKind(kind);
      const name = str(args, "name", 80);
      if (made && name) await renameProject(made, name);
      return ok(openNow());
    }
    case "build":
      return build(call, signal, progress);
    case "get_preview_url":
      return ok(previewUrl(location.origin, getState().lane, str(args, "path", 500)));
    case "read_file": {
      const checked = readablePath(str(args, "path", 500));
      if ("error" in checked) return no(checked.error);
      const text = await readFile(checked.path);
      if (text === null) return no(`There's no file ${checked.path} in the project.`);
      return ok(text.length > MAX_READ ? `${text.slice(0, MAX_READ)}\n… (cut at ${MAX_READ} characters)` : text);
    }
    case "publish": {
      if (getState().busy) return no("Noveo's agent is busy with a turn. Publish once it's done.");
      // The agent's own publish: the same approval card in the tab, the same security check.
      const { publishTool } = await import("@/tools/publish");
      const out = await publishTool().execute({ site: str(args, "site", 80) }, { signal });
      return ok(typeof out === "string" ? out : JSON.stringify(out));
    }
    default: {
      // The chat, files, the terminal, the preview, versions and the model (./moreTools.ts).
      const { moreTools } = await import("./moreTools");
      const tool = moreTools.find((t) => t.name === call.tool);
      if (!tool) return no(`This Noveo tab doesn't know ${call.tool}. Reload it.`);
      try { return ok(await tool.run(args, signal)); } catch (e) { return no(e instanceof Error ? e.message : String(e)); }
    }
  }
}
