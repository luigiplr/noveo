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
import { COLLECT, readSession } from "./sessionRead";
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

/**
 * Every project shares Linux's home and runs in the same folder, so a CLI's newest session there
 * can be another project's. Each CLI's last launch is kept: the project it was for, and the
 * newest session there was then. A session belongs to a project when it is the one already kept
 * for it, or appeared after that project launched the CLI.
 */
type Launch = { project: string; before: string };
const LAUNCH_KEY = "harness.launches";


/** Reads one CLI's newest session for the project: Linux finds and prints the files, this page parses them (./sessionRead.ts). Null when it can't. */
async function readCli(id: CliId): Promise<Read | null> {
  try {
    const r = await linux.guestExec("sh", ["-lc", COLLECT, "sh", id, linux.APP_DIR], { timeoutMs: 20_000 });
    if (r.exitCode !== 0) return null;
    return readSession(id, new TextDecoder().decode(r.stdout));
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
async function timeline(project: string): Promise<{ turns: Turn[]; sessions: Partial<Record<CliId, string>>; newest: Partial<Record<CliId, string>> }> {
  const cache = (await kv.get<Partial<Record<CliId, Read>>>(cacheKey(project)).catch(() => undefined)) ?? {};
  const launches = (await kv.get<Partial<Record<CliId, Launch>>>(LAUNCH_KEY).catch(() => undefined)) ?? {};
  const installed = CLI_IDS.filter((id) => harnessState().installed[id]);
  const read = linux.linuxBooted() ? await Promise.all(installed.map(readCli)) : installed.map(() => null);
  const newest: Partial<Record<CliId, string>> = {};
  let changed = false;
  installed.forEach((id, i) => {
    const r = read[i];
    if (!r?.session) return;
    newest[id] = r.session;
    const l = launches[id];
    const mine = r.session === cache[id]?.session || (l?.project === project && r.session !== l.before);
    if (mine) { cache[id] = r; changed = true; }
  });
  if (changed) void kv.set(cacheKey(project), cache).catch(() => {});
  const { history } = await readConversation(project).catch(() => ({ history: [] as FxHistory }));
  const turns = [
    ...fxTurns(history),
    ...CLI_IDS.flatMap((id) => (cache[id]?.turns ?? []).map((t) => ({ ...t, by: id as HarnessId }))),
  ].sort((a, b) => a.at - b.at);
  return { turns, sessions: Object.fromEntries(CLI_IDS.map((id) => [id, cache[id]?.session ?? ""])), newest };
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
  const { turns, sessions, newest } = await timeline(project);
  const launches = (await kv.get<Partial<Record<CliId, Launch>>>(LAUNCH_KEY).catch(() => undefined)) ?? {};
  launches[id] = { project, before: newest[id] ?? "" };
  await kv.set(LAUNCH_KEY, launches).catch(() => {});
  const mine = turns.findLastIndex((t) => t.by === id);
  const after = turns.slice(mine + 1);
  // Its own session is the newest work, and the newest in Linux (what --continue picks): it
  // carries on exactly where it was.
  if (mine >= 0 && sessions[id] && sessions[id] === newest[id] && !after.length) return { resume: true, handoff: "" };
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
