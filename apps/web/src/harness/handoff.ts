// One conversation across harnesses. Each harness keeps its own record: fx its session
// (src/ui/fxConversation.ts), each CLI its session files in Linux's home (Claude Code's and pi's
// JSONL, Codex's rollouts, OpenCode's storage). This reads them into one timeline, kept in
// IndexedDB too, so a reload or another harness can pick the work up:
//
// - A harness whose own session is the newest work continues it natively (--continue, or
//   Codex's `resume --last`), with its exact tool history.
// - A harness opened after another one worked starts a fresh session told what happened so far
//   (its system-prompt flag, or fx's next prompt), as a few lines per turn.
//
// No CLI can read another's session format, and writing theirs breaks with each release, so the
// handoff is a summary rather than a transplant. A format we can't read is skipped, quietly.
import * as linux from "@/linux";
import { kv } from "@/ui/kv";
import { getState } from "@/ui/factory";
import { readConversation } from "@/ui/fxConversation";
import type { FxHistory } from "@/ui/fxSync";
import { CLIS, harnessName, type CliId, type HarnessId } from "./catalog";
import { harnessState } from "./state";

/** One turn of any harness, in a few words. */
type Turn = { by: HarnessId; user: string; did: string[]; reply: string; at: number };
type Read = { session: string; turns: Omit<Turn, "by">[] };

const cacheKey = (project: string) => `harness.${project}.turns`;
const CLI_IDS = Object.keys(CLIS) as CliId[];

// Runs in Linux with the disk's Node: finds the CLI's newest session for the project folder and
// prints its turns as JSON. Plain Node, no packages; any shape it doesn't know reads as nothing.
const READ_SESSION = String.raw`const fs = require("node:fs"), path = require("node:path");
const [cli, dir] = process.argv.slice(1), home = process.env.HOME;
const exists = (p) => { try { fs.accessSync(p); return true; } catch { return false; } };
const newest = (files) => files.map((f) => [f, fs.statSync(f).mtimeMs]).sort((a, b) => b[1] - a[1]).map((x) => x[0]);
const walk = (d, out = []) => { if (!exists(d)) return out; for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); e.isDirectory() ? walk(p, out) : out.push(p); } return out; };
const lines = (f) => fs.readFileSync(f, "utf8").split("\n").flatMap((l) => { try { return l ? [JSON.parse(l)] : []; } catch { return []; } });
const json = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const time = (v) => (typeof v === "number" ? v : Date.parse(v) || 0);
const texts = (c) => (typeof c === "string" ? [c] : Array.isArray(c) ? c.filter((x) => x && (x.type === "text" || x.type === "input_text" || x.type === "output_text") && typeof x.text === "string").map((x) => x.text) : []);
const arg = (a) => { if (typeof a === "string") { try { a = JSON.parse(a); } catch { return a.split("\n")[0].slice(0, 80); } } a = a || {}; const v = a.file_path ?? a.path ?? a.filePath ?? a.command ?? a.cmd ?? a.pattern ?? a.query ?? a.url ?? ""; return (Array.isArray(v) ? v.join(" ") : String(v)).split("\n")[0].slice(0, 80); };
const turns = []; let cur = null;
const user = (t, at) => { t = t.trim(); if (!t || t.startsWith("<")) return; cur = { user: t.slice(0, 600), did: [], reply: "", at }; turns.push(cur); };
const reply = (t, at) => { if (cur && t.trim()) { cur.reply = t.trim().slice(0, 800); cur.at = at || cur.at; } };
const tool = (name, a, at) => { if (cur && cur.did.length < 30) { cur.did.push((name + " " + arg(a)).trim()); cur.at = at || cur.at; } };
let session = "";
if (cli === "claude") {
  const f = newest(walk(path.join(home, ".claude/projects", dir.replace(/[^a-zA-Z0-9]/g, "-"))).filter((f) => f.endsWith(".jsonl")))[0];
  if (f) { session = f; for (const o of lines(f)) { if (o.isMeta || o.isSidechain) continue; const at = time(o.timestamp), c = o.message && o.message.content;
    if (o.type === "user") texts(c).forEach((t) => user(t, at));
    if (o.type === "assistant" && Array.isArray(c)) for (const x of c) x.type === "text" ? reply(x.text, at) : x.type === "tool_use" && tool(x.name, x.input, at); } }
} else if (cli === "pi") {
  const f = newest(walk(path.join(home, ".pi/agent/sessions", "--" + dir.replace(/^\//, "").replace(/\//g, "-") + "--")).filter((f) => f.endsWith(".jsonl")))[0];
  if (f) { session = f; for (const o of lines(f)) { if (o.type !== "message" || !o.message) continue; const at = time(o.timestamp), m = o.message;
    if (m.role === "user") texts(m.content).forEach((t) => user(t, at));
    if (m.role === "assistant" && Array.isArray(m.content)) for (const x of m.content) x.type === "text" ? reply(x.text, at) : x.type === "toolCall" && tool(x.name, x.arguments, at); } }
} else if (cli === "codex") {
  const f = newest(walk(path.join(process.env.CODEX_HOME || path.join(home, ".codex"), "sessions")).filter((f) => f.endsWith(".jsonl"))).find((f) => { const first = lines(f)[0]; return first && first.payload && first.payload.cwd === dir; });
  if (f) { session = f; for (const o of lines(f)) { const p = o.payload || {}, at = time(o.timestamp); if (o.type !== "response_item") continue;
    if (p.type === "message" && p.role === "user") texts(p.content).forEach((t) => user(t, at));
    if (p.type === "message" && p.role === "assistant") texts(p.content).forEach((t) => reply(t, at));
    if (p.type === "function_call" || p.type === "custom_tool_call" || p.type === "local_shell_call") tool(p.name || "shell", p.arguments ?? p.input ?? (p.action && p.action.command), at); } }
} else if (cli === "opencode") {
  const root = path.join(home, ".local/share/opencode/storage");
  const s = walk(path.join(root, "session")).filter((f) => f.endsWith(".json")).map(json).filter((x) => x && x.directory === dir).sort((a, b) => ((b.time && b.time.updated) || 0) - ((a.time && a.time.updated) || 0))[0];
  if (s) { session = s.id; const msgs = walk(path.join(root, "message", s.id)).map(json).filter(Boolean).sort((a, b) => ((a.time && a.time.created) || 0) - ((b.time && b.time.created) || 0));
    for (const m of msgs) { const at = (m.time && m.time.created) || 0; const parts = walk(path.join(root, "part", m.id)).map(json).filter(Boolean);
      for (const p of parts) { if (p.type === "text" && !p.synthetic) m.role === "user" ? user(p.text, at) : reply(p.text, at); else if (p.type === "tool" && m.role === "assistant") tool(p.tool, p.state && p.state.input, at); } } }
}
process.stdout.write(JSON.stringify({ session, turns: turns.slice(-30) }));`;

/** Reads one CLI's newest session for the project from Linux, or null when it can't. */
async function readCli(id: CliId): Promise<Read | null> {
  try {
    const r = await linux.guestExec("sh", ["-lc", 'exec node -e "$0" "$1" "$2"', READ_SESSION, id, linux.APP_DIR], { timeoutMs: 20_000 });
    if (r.exitCode !== 0) return null;
    const out = JSON.parse(new TextDecoder().decode(r.stdout)) as Read;
    return Array.isArray(out?.turns) ? out : null;
  } catch {
    return null;
  }
}

/** fx's turns, from its saved conversation (the Chat and the fx terminal share it). */
function fxTurns(history: FxHistory): Turn[] {
  return history.flatMap((t) => {
    const user = (t.user?.text ?? "").trim();
    if (!user) return [];
    const did = (t.execution?.tool_steps ?? []).flatMap((s) => (s.tool_calls ?? []).map((c) => {
      let a: Record<string, unknown> = {};
      try { a = JSON.parse(c.arguments_json ?? "{}") as Record<string, unknown>; } catch {}
      const v = a.path ?? a.file_path ?? a.command ?? a.cmd ?? a.pattern ?? a.query ?? a.url ?? "";
      return `${c.name} ${String(v).split("\n")[0]!.slice(0, 80)}`.trim();
    })).slice(0, 30);
    return [{ by: "fx" as const, user: user.slice(0, 600), did, reply: (t.assistant ?? "").trim().slice(0, 800), at: t.execution?.turn_summary?.completed_at_ms ?? 0 }];
  });
}

/**
 * Every harness's turns in the project, oldest first. The CLIs that are installed are read from
 * Linux and kept in IndexedDB; one that can't be read now (Linux busy, a reset disk) keeps what
 * was read last.
 */
async function timeline(project: string): Promise<{ turns: Turn[]; sessions: Partial<Record<CliId, string>> }> {
  const cache = (await kv.get<Partial<Record<CliId, Read>>>(cacheKey(project)).catch(() => undefined)) ?? {};
  const installed = CLI_IDS.filter((id) => harnessState().installed[id]);
  const read = linux.linuxBooted() ? await Promise.all(installed.map(readCli)) : installed.map(() => null);
  let changed = false;
  installed.forEach((id, i) => {
    const r = read[i];
    if (r && r.session) { cache[id] = r; changed = true; }
  });
  if (changed) void kv.set(cacheKey(project), cache).catch(() => {});
  const { history } = await readConversation(project).catch(() => ({ history: [] as FxHistory }));
  const turns = [
    ...fxTurns(history),
    ...CLI_IDS.flatMap((id) => (cache[id]?.turns ?? []).map((t) => ({ ...t, by: id as HarnessId }))),
  ].sort((a, b) => a.at - b.at);
  return { turns, sessions: Object.fromEntries(CLI_IDS.map((id) => [id, cache[id]?.session ?? ""])) };
}

const MAX_CHARS = 8000;

/** The turns, as the note a harness gets: newest kept when it runs long. */
function note(turns: Turn[]): string {
  const lines: string[] = [];
  let size = 0;
  for (const t of [...turns].reverse()) {
    const line = [
      `- ${harnessName(t.by)}. Asked: ${t.user}`,
      t.did.length ? `  Did: ${t.did.join("; ")}` : "",
      t.reply ? `  Replied: ${t.reply}` : "",
    ].filter(Boolean).join("\n");
    if (size + line.length > MAX_CHARS) break;
    lines.unshift(line);
    size += line.length;
  }
  if (!lines.length) return "";
  return `This project's conversation so far, from the coding agents that worked on it before you (oldest first). The files already hold this work. Carry on from here; don't redo it.\n\n${lines.join("\n")}`;
}

/** How a CLI starts: continuing its own session, or fresh with the conversation so far (or neither). */
async function cliStart(project: string, id: CliId): Promise<{ resume: boolean; handoff: string }> {
  const { turns, sessions } = await timeline(project);
  const mine = turns.findLastIndex((t) => t.by === id);
  const after = turns.slice(mine + 1);
  // Its own session is the newest work: it carries on exactly where it was.
  if (mine >= 0 && sessions[id] && !after.length) return { resume: true, handoff: "" };
  return { resume: false, handoff: note(turns) };
}

/** For fx's next turn: what other harnesses did since its last turn, or "". */
export async function fxHandoff(project: string): Promise<string> {
  if (!CLI_IDS.some((id) => harnessState().installed[id])) return "";
  const { turns } = await timeline(project);
  const mine = turns.findLastIndex((t) => t.by === "fx");
  const after = turns.slice(mine + 1);
  return after.length ? note(after) : "";
}

const HANDOFF_FILE = "/home/user/.local/share/noveo/handoff.md";

/**
 * A CLI's launch with the project's conversation: its own resume flag when its session is the
 * newest work, else the conversation so far added to its instructions (Claude Code's and pi's
 * --append-system-prompt, Codex's developer_instructions, a file in OpenCode's instructions).
 * A launch it can't work out starts as it would have.
 */
export async function withConversation(id: CliId, launch: Promise<{ args: string[]; env: Record<string, string> }>) {
  const base = await launch;
  const start = await cliStart(getState().projectId ?? "default", id).catch(() => ({ resume: false, handoff: "" }));
  const { args, env } = base;
  switch (id) {
    case "claude":
    case "pi":
      if (start.resume) return { args: ["--continue", ...args], env };
      return start.handoff ? { args: [...args, "--append-system-prompt", start.handoff], env } : base;
    case "codex":
      if (start.resume) return { args: ["resume", "--last", ...args], env };
      // A TOML basic string: JSON's escapes are TOML's.
      return start.handoff ? { args: [...args, "-c", `developer_instructions=${JSON.stringify(start.handoff)}`], env } : base;
    case "opencode": {
      if (start.resume) return { args: ["--continue", ...args], env };
      if (!start.handoff) return base;
      const wrote = await linux.guestExec("sh", ["-c", 'mkdir -p "${0%/*}" && cat > "$0"', HANDOFF_FILE], { input: start.handoff, timeoutMs: 10_000 }).then((r) => r.exitCode === 0).catch(() => false);
      if (!wrote) return base;
      const config = JSON.parse(env.OPENCODE_CONFIG_CONTENT ?? "{}") as { instructions?: string[] };
      return { args, env: { ...env, OPENCODE_CONFIG_CONTENT: JSON.stringify({ ...config, instructions: [...(config.instructions ?? []), HANDOFF_FILE] }) } };
    }
  }
}
