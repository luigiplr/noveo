// The tools past the first six (./tools.ts runTool): the chat, files, the terminal, the preview,
// versions and the model, each one the page's own function. The Relay's MCP endpoint
// (apps/relay/src-tauri/src/mcp.rs) and the browser's own agent (src/webMcp) both serve them. No
// tool reads or sets the keys and sign-ins in Settings, and none reaches past this tab's projects.
import { readablePath, str } from "./protocol";
import type { WebTool } from "@/webMcp/api";

const MAX_OUT = 64 * 1024;
const cut = (s: string) => (s.length > MAX_OUT ? `${s.slice(0, MAX_OUT)}\n… (cut at ${MAX_OUT} characters)` : s);
const obj = (properties: Record<string, unknown> = {}, required: string[] = []) => ({ type: "object", properties, ...(required.length ? { required } : {}) });
const text = (description: string) => ({ type: "string", description });
const read = { readOnlyHint: true };

const factory = () => import("@/ui/factory");
const collab = () => import("@/collab/session");

/** Resolves once the shared session leaves `phase`, or after `ms`. */
async function settle(phase: "starting" | "joining", ms: number, signal: AbortSignal) {
  const c = await collab();
  if (c.getCollab().phase !== phase) return;
  await new Promise<void>((resolve) => {
    const done = () => { off(); clearTimeout(t); signal.removeEventListener("abort", done); resolve(); };
    const off = c.onCollab(() => { if (c.getCollab().phase !== phase) done(); });
    const t = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}

/** Who's here and how to bring someone in, as the agent reads it. */
async function sessionText(): Promise<string> {
  const c = await collab();
  const st = c.getCollab();
  if (st.phase !== "live") return st.phase === "idle" ? "Not in a shared session. share_project starts one, join_session joins one." : `The session is ${st.phase}.`;
  const lines = [
    `${st.role === "owner" ? "You're sharing" : "You've joined"} "${st.project ?? "the project"}"${st.owner && st.role === "guest" ? `, shared by ${st.owner.name}` : ""}.`,
    `Invite link: ${c.inviteLink()} (code ${st.code})`,
    `Here now: ${st.peers.map((p) => `${p.name}${p.self || p.owner ? ` (${[p.self ? "this tab" : "", p.owner ? "owner" : ""].filter(Boolean).join(", ")})` : ""}${p.doing ? `, ${p.doing}` : ""}`).join("; ") || "nobody else yet"}.`,
  ];
  if (st.ownerAi) lines.push(`The owner's AI (${st.ownerAi.model}) is ${st.ownerAi.sharing ? "shared with everyone" : "not shared"}.`);
  if (st.turns.running) lines.push(`Running: ${st.turns.running.ask.by.name}: ${st.turns.running.ask.text.slice(0, 200)}`);
  if (st.turns.queue.length) lines.push(`Queued: ${st.turns.queue.map((a) => `${a.by.name}: ${a.text.slice(0, 80)}`).join(" | ")}`);
  return lines.join("\n");
}
const busyWhy = async () => {
  const s = (await factory()).getState();
  return s.busy || s.fxTurn ? "Noveo's agent is busy with a turn. Wait for it, or call stop." : null;
};

/** The open project, for tools that need one. */
async function needProject() {
  const s = (await factory()).getState();
  if (!s.linuxReady) throw new Error("Noveo is still starting Linux in this tab. Try again in a moment.");
  if (!s.projectId) throw new Error("No project is open. Call open_project first.");
}

function chatText(items: import("@/ui/factory").ChatItem[]): string {
  return items.map((c) => {
    switch (c.kind) {
      case "user": return `${c.by?.name ?? "Person"}: ${c.text}`;
      case "agent": return `Agent: ${c.text}`;
      case "tool": return `  [${c.name}${c.arg ? ` ${c.arg}` : ""}: ${c.state}]`;
      case "meta": return `  (${c.text})`;
      case "thought": return null;
    }
  }).filter(Boolean).join("\n");
}

/** Tools as WebMCP describes them; the Relay serves the same names and schemas (mcp.rs). */
export const moreTools: WebTool[] = [
  {
    name: "rename_project", title: "Rename a project", description: "Renames a project. Left out, id is the open project.",
    inputSchema: obj({ name: text("The new name."), id: text("A project id from list_projects.") }, ["name"]),
    async run(args) {
      const f = await factory();
      const name = str(args, "name", 80);
      const id = str(args, "id", 100) ?? f.getState().projectId;
      if (!name) throw new Error("Pass a name.");
      if (!id || !f.getState().projects.some((p) => p.id === id)) throw new Error("There's no such project. Call list_projects for the ids.");
      await f.renameProject(id, name);
      return `Renamed it to ${name}.`;
    },
  },
  {
    name: "delete_project", title: "Delete a project", description: "Deletes a project and its files from this browser for good. Ask the person first.",
    inputSchema: obj({ id: text("A project id from list_projects.") }, ["id"]),
    annotations: { consequentialHint: true },
    async run(args) {
      const f = await factory();
      const id = str(args, "id", 100);
      const p = f.getState().projects.find((x) => x.id === id);
      if (!id || !p) throw new Error("There's no such project. Call list_projects for the ids.");
      if (p.elsewhere) throw new Error("That project is open in another tab. Close it there first.");
      if (await busyWhy()) throw new Error((await busyWhy())!);
      await f.deleteProject(id);
      return `Deleted ${p.name}.`;
    },
  },

  {
    name: "read_chat", title: "Read the chat", description: "The open project's conversation with Noveo's agent, newest last, and any questions it is waiting on (answer them with answer_question).",
    inputSchema: obj({ last: { type: "number", description: "How many items, newest last. Default 30." } }),
    annotations: { ...read, untrustedContentHint: true },
    async run(args) {
      const s = (await factory()).getState();
      const n = Math.min(200, Math.max(1, Math.floor(Number(args.last) || 30)));
      const lines = [chatText(s.chat.slice(-n)) || "(No messages yet.)"];
      if (s.busy || s.fxTurn) lines.push("", `The agent is working${s.activity ? `: ${s.activity}` : ""}.`);
      if (s.question) lines.push("", "Waiting on answers:", ...s.question.questions.map((q, i) => `${i + 1}. ${q.question}${q.options?.length ? ` (options: ${q.options.map((o) => o.label).join(" / ")})` : ""}`));
      return cut(lines.join("\n"));
    },
  },
  {
    name: "answer_question", title: "Answer the agent's questions", description: "Answers the questions Noveo's agent is waiting on (read_chat lists them), one answer per question, in order.",
    inputSchema: obj({ answers: { type: "array", items: { type: "string" }, description: "One answer per question." } }, ["answers"]),
    async run(args) {
      const f = await factory();
      const q = f.getState().question;
      if (!q) throw new Error("The agent isn't waiting on any questions.");
      const answers = Array.isArray(args.answers) ? args.answers.map((a) => String(a).slice(0, 4000)) : [];
      if (answers.length !== q.questions.length) throw new Error(`Pass ${q.questions.length} answer${q.questions.length === 1 ? "" : "s"}, one per question.`);
      f.answerQuestion(answers);
      return "Answered. The agent carries on.";
    },
  },
  {
    name: "stop", title: "Stop the agent", description: "Stops the turn Noveo's agent is running, as the Chat's Stop button does.",
    inputSchema: obj(),
    async run() {
      const f = await factory();
      if (!f.getState().busy && !f.getState().fxTurn) return "Nothing was running.";
      f.stop();
      return "Stopped.";
    },
  },
  {
    name: "new_chat", title: "New chat", description: "Starts a new conversation for the open project. The files stay as they are.",
    inputSchema: obj(),
    async run() {
      if (await busyWhy()) throw new Error((await busyWhy())!);
      await (await factory()).newChat();
      return "Started a new chat.";
    },
  },

  {
    name: "list_files", title: "List files", description: "The open project's files, by path (no node_modules, .next or .git).",
    inputSchema: obj(), annotations: read,
    async run() {
      await needProject();
      const files = await (await import("@/linux")).listFiles();
      return cut(files.join("\n") || "(No files.)");
    },
  },
  {
    name: "write_file", title: "Write a file", description: "Writes a text file in the open project, whole (made if it's new). The preview updates by itself. For changes you can describe, build is usually better.",
    inputSchema: obj({ path: text("A path in the project, like app/page.tsx."), content: text("The file's whole new content.") }, ["path", "content"]),
    async run(args) {
      await needProject();
      const checked = readablePath(str(args, "path", 500));
      if ("error" in checked) throw new Error(checked.error);
      if (typeof args.content !== "string") throw new Error("Pass the file's content as text.");
      if (await busyWhy()) throw new Error((await busyWhy())!);
      await (await import("@/linux")).writeFile(checked.path, args.content);
      (await factory()).fileChanged();
      return `Wrote ${checked.path}.`;
    },
  },
  {
    name: "run_command", title: "Run a command", description: "Runs a shell command in the project's folder, in the Linux running in this tab (Bun, Node, git, PHP…), and returns its output.",
    inputSchema: obj({ command: text("A shell command line."), timeout_seconds: { type: "number", description: "Default 120, at most 600." } }, ["command"]),
    annotations: { consequentialHint: true, untrustedContentHint: true },
    async run(args, signal) {
      await needProject();
      const command = str(args, "command", 8000);
      if (!command) throw new Error("Pass a command.");
      const seconds = Math.min(600, Math.max(1, Number(args.timeout_seconds) || 120));
      const r = await (await import("@/linux")).exec(command, seconds * 1000, signal);
      (await factory()).fileChanged();
      return cut(`Exit code ${r.code ?? "none"}\n${r.output}`);
    },
  },

  {
    name: "check_preview", title: "Check the preview", description: "Opens a route in the preview and reports how it went: status, build and runtime errors, and the page's text.",
    inputSchema: obj({ path: text("A route, like /about. Left out: the page the preview is on.") }),
    annotations: { ...read, untrustedContentHint: true },
    async run(args) {
      await needProject();
      const f = await factory();
      const path = str(args, "path", 500);
      if (path) await (await import("@/ui/factory/previewCheck")).navigate(path);
      return cut(await f.check(path));
    },
  },
  {
    name: "restart_preview", title: "Restart the preview", description: "Restarts the project's dev server, for when the preview is stuck or down.",
    inputSchema: obj(),
    async run() {
      await needProject();
      await (await factory()).restartPreview();
      return "Restarted the dev server.";
    },
  },

  {
    name: "set_layout", title: "Arrange the workspace", description: "Sizes and switches the tab's panes: the right one (the preview, terminal or editor) can take the whole window (full), most of it (large), an even split, a small part, or step aside (hidden). Pass only what should change; returns the layout after. The browser's own full screen needs the person's click.",
    inputSchema: obj({
      right: { type: "string", enum: ["full", "large", "even", "small", "hidden"], description: "The right pane's size." },
      tab: { type: "string", enum: ["preview", "terminal", "editor"], description: "What the right pane shows." },
      left: { type: "string", enum: ["chat", "terminal"], description: "What the left pane shows." },
    }),
    async run(args) {
      const pick = <T extends string>(key: string, from: readonly T[]) => { const v = str(args, key, 20); return v && (from as readonly string[]).includes(v) ? (v as T) : undefined; };
      const { requestLayout } = await import("@/ui/layoutControl");
      const now = await requestLayout({ right: pick("right", ["full", "large", "even", "small", "hidden"] as const), tab: pick("tab", ["preview", "terminal", "editor"] as const), left: pick("left", ["chat", "terminal"] as const) });
      if (!now) throw new Error("No workspace is showing in this tab. Open a project first.");
      if (now.phone) return `This tab is on a phone, which shows one pane at a time: now ${now.tab}.`;
      return `Right pane: ${now.right === "custom" ? `${now.rightPercent}% of the width` : now.right}, showing ${now.tab}. Left pane: ${now.left}.`;
    },
  },

  {
    name: "list_versions", title: "List versions", description: "The open project's saved versions, oldest first: each turn of the agent and each version the person saved.",
    inputSchema: obj(), annotations: read,
    async run() {
      const { versions } = (await factory()).getState();
      return versions.length ? versions.map((v) => `${v.sha ? v.sha.slice(0, 12) : `#${v.n}`}  ${v.time ? new Date(v.time).toISOString().slice(0, 16).replace("T", " ") + "  " : ""}${v.label}`).join("\n") : "(No versions yet.)";
    },
  },
  {
    name: "save_version", title: "Save a version", description: "Saves the project's files as they are now as a version, with a label.",
    inputSchema: obj({ label: text("What changed, in a few words.") }, ["label"]),
    async run(args) {
      await needProject();
      const label = str(args, "label", 120);
      if (!label) throw new Error("Pass a label.");
      await (await factory()).saveVersion(label);
      return `Saved "${label}".`;
    },
  },
  {
    name: "restore_version", title: "Restore a version", description: "Puts the project's files back as they were at a version (from list_versions), as a new version, so it can be undone.",
    inputSchema: obj({ version: text("A version's id from list_versions: a commit, or #n.") }, ["version"]),
    async run(args) {
      await needProject();
      const f = await factory();
      const raw = str(args, "version", 64);
      if (!raw) throw new Error("Pass a version from list_versions.");
      const n = /^#?(\d+)$/.exec(raw)?.[1];
      const v = f.getState().versions.find((x) => (n && !x.sha ? x.n === Number(n) : !!x.sha && x.sha.startsWith(raw)));
      if (!v) throw new Error("There's no such version. Call list_versions.");
      await f.restoreVersion(v.sha ?? v.n);
      return `Restored "${v.label}".`;
    },
  },

  {
    name: "list_models", title: "List models", description: "The model Noveo's agent uses, and every model source set up in this browser with its models. Keys and sign-ins are set up by the person in Settings.",
    inputSchema: obj(), annotations: read,
    async run() {
      const { getState } = await factory();
      const st = await import("@/ui/settings");
      const cur = getState().settings;
      // The source in use first (it may be a default that was never saved), then the others set up.
      const others = st.PRESETS.filter((p) => (cur.unset || p.id !== cur.preset) && (p.available?.() ?? true) && st.isConfigured(p.id)).map((p) => st.configFor(p.id));
      const sources = cur.unset ? others : [cur, ...others];
      const lists = await Promise.all(sources.map((s) => Promise.race([st.fetchModels(s).catch(() => [] as string[]), new Promise<string[]>((r) => setTimeout(() => r([]), 8000))])));
      const lines = [cur.unset ? "No model is chosen yet." : `In use: ${cur.model} from ${st.presetOf(cur.preset).label} (source ${cur.preset}).`, ""];
      if (!sources.length) lines.push("No sources are set up. The person adds one in Settings → Models.");
      sources.forEach((s, i) => lines.push(`${st.presetOf(s.preset).label} (source ${s.preset}): ${[...new Set([s.model, ...(lists[i] ?? [])].filter(Boolean))].slice(0, 60).join(", ")}`));
      return cut(lines.join("\n"));
    },
  },
  {
    name: "set_model", title: "Choose the model", description: "Chooses the model Noveo's agent uses, from a source list_models shows.",
    inputSchema: obj({ model: text("A model id."), source: text("A source id from list_models. Left out: the source in use.") }, ["model"]),
    async run(args) {
      const f = await factory();
      const st = await import("@/ui/settings");
      const model = str(args, "model", 200);
      if (!model) throw new Error("Pass a model id.");
      const cur = f.getState().settings;
      const source = str(args, "source", 80) ?? (cur.unset ? undefined : cur.preset);
      const preset = st.PRESETS.find((p) => p.id === source);
      const inUse = !cur.unset && preset?.id === cur.preset;
      if (!preset || (!inUse && (!(preset.available?.() ?? true) || !st.isConfigured(preset.id)))) throw new Error("That source isn't set up in this browser. Call list_models.");
      const next = preset.id === cur.preset && !cur.unset ? { ...cur, model } : { ...st.configFor(preset.id), model, unset: false };
      f.updateSettings(next);
      if (next.preset !== cur.preset) st.saveProviderConfig(next);
      return `Noveo's agent now uses ${model} from ${preset.label}.`;
    },
  },

  {
    name: "share_project", title: "Share the project", description: "Starts a live shared session for the open project and returns its invite link. People who open the link edit with you live, each in their own browser. Already sharing: returns the link and who's here.",
    inputSchema: obj({ name: text("The name others see for the person, needed the first time only.") }),
    annotations: { consequentialHint: true },
    async run(args, signal) {
      await needProject();
      const c = await collab();
      if (c.getCollab().phase === "live") return sessionText();
      if (c.getCollab().phase !== "idle") throw new Error("A session is already starting or joining. Call get_session.");
      const name = str(args, "name", 40);
      if (name) c.setName(name);
      if (!c.getCollab().name) throw new Error("Pass name: what the others will see for the person. Ask them if you don't know.");
      await c.startSharing();
      await settle("starting", 30_000, signal);
      const st = c.getCollab();
      if (st.phase !== "live") throw new Error(st.error ?? "Couldn't start sharing. Try again.");
      return sessionText();
    },
  },
  {
    name: "join_session", title: "Join a shared session", description: "Joins someone's shared session from its invite link or code. Its project opens in the tab in place of the one open now, which stays saved. The person must have joined one before in this browser (a name and the terms); if not, they open the invite link themselves.",
    inputSchema: obj({ invite: text("The invite link (noveo.dev/join#…) or its code.") }, ["invite"]),
    annotations: { consequentialHint: true },
    async run(args, signal) {
      const c = await collab();
      const invite = str(args, "invite", 400);
      if (!invite || !c.parseCodeInput(invite)) throw new Error("That doesn't look like an invite. Pass the noveo.dev/join link or its code.");
      if (c.getCollab().phase === "live") throw new Error("Already in a session. Call leave_session first.");
      // Joining agrees to the terms and shows a name: only the person can do that the first time.
      const { termsAccepted } = await import("@/legal");
      if (!c.getCollab().name || !termsAccepted()) throw new Error("The person hasn't joined a session in this browser before. Ask them to open the invite link themselves; it asks their name and the terms once.");
      if (await busyWhy()) throw new Error((await busyWhy())!);
      await c.join(invite);
      await settle("joining", 90_000, signal);
      const st = c.getCollab();
      if (st.phase !== "live") { if (st.phase === "joining") await c.cancelJoin(); throw new Error(st.error ?? "Couldn't reach the session. The owner's tab may be closed."); }
      return sessionText();
    },
  },
  {
    name: "get_session", title: "Shared session", description: "The shared session this tab is in, if any: the invite link, who's here and what each is doing, and the agent's queue.",
    inputSchema: obj(), annotations: read,
    async run() { return sessionText(); },
  },
  {
    name: "leave_session", title: "Leave or stop sharing", description: "The owner stops sharing, which ends the session for everyone. A guest leaves; keep_copy keeps the project as a copy of their own.",
    inputSchema: obj({ keep_copy: { type: "boolean", description: "A guest only: keep a copy of the project. Default false." } }),
    annotations: { consequentialHint: true },
    async run(args) {
      const c = await collab();
      const st = c.getCollab();
      if (st.phase !== "live") return "Not in a session.";
      if (st.role === "owner") { await c.stopSharing(); return "Stopped sharing. The session ended for everyone."; }
      await c.leave(args.keep_copy === true);
      return args.keep_copy === true ? "Left, with a copy of the project." : "Left the session.";
    },
  },
];
