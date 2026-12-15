// A CLI's newest session for the project, for handoffs (src/harness/handoff.ts). Linux only finds
// the files and prints them (COLLECT, sh with jq, ~10 ms to start); this page parses them. Session
// logs grow to megabytes, and parsing them on the emulated CPU took seconds; here it takes
// milliseconds. Each CLI's format is read as far as we know it: any shape we don't know reads as
// nothing. Pure, with no imports, so scripts/session-read.test.mjs runs it.

type SessionTurn = { user: string; did: string[]; reply: string; at: number };
export type SessionRead = { session: string; turns: SessionTurn[] };
type CliId = "claude" | "pi" | "codex" | "opencode";

/**
 * Prints the files of a CLI's newest session in the project, each as \x1e<path>\x1f<content>:
 * `sh -c COLLECT sh <cli> <project dir>`. Claude Code and pi keep a JSONL per session in a folder
 * named after the project; Codex keeps its rollouts by date, the project in each one's first line;
 * OpenCode keeps a JSON per session, message and part.
 */
export const COLLECT = String.raw`cli=$1 dir=$2
emit() { for f in "$@"; do [ -f "$f" ] && printf '\036%s\037' "$f" && cat "$f"; done; return 0; }
newest() { find "$1" -type f -name '*.jsonl' 2>/dev/null | xargs -r ls -t 2>/dev/null | head -n 1; }
case "$cli" in
  claude) emit "$(newest "$HOME/.claude/projects/$(printf '%s' "$dir" | sed 's/[^a-zA-Z0-9]/-/g')")" ;;
  pi) emit "$(newest "$HOME/.pi/agent/sessions/--$(printf '%s' "$dir" | sed 's|^/||; s|/|-|g')--")" ;;
  codex)
    ch=$CODEX_HOME; [ -n "$ch" ] || ch="$HOME/.codex"
    find "$ch/sessions" -type f -name '*.jsonl' 2>/dev/null | xargs -r ls -t 2>/dev/null | while IFS= read -r f; do
      if head -n 1 "$f" | jq -e --arg d "$dir" '.payload.cwd == $d' >/dev/null 2>&1; then emit "$f"; break; fi
    done ;;
  opencode)
    root="$HOME/.local/share/opencode/storage"
    id=$(find "$root/session" -type f -name '*.json' 2>/dev/null | xargs -r cat 2>/dev/null |
      jq -rs --arg d "$dir" '[.[] | objects | select(.directory == $d)] | max_by(.time.updated // 0) | .id // empty' 2>/dev/null)
    [ -n "$id" ] || exit 0
    printf '\036session\037%s' "$id"
    for m in "$root/message/$id"/*.json; do
      [ -f "$m" ] || continue
      emit "$m"
      mid=$(jq -r '.id // empty' "$m" 2>/dev/null)
      [ -n "$mid" ] && for p in "$root/part/$mid"/*.json; do emit "$p"; done
    done ;;
esac
exit 0`;

/** The files COLLECT printed, in order. */
export function splitFiles(out: string): { path: string; text: string }[] {
  return out.split("\x1e").slice(1).flatMap((rec) => {
    const i = rec.indexOf("\x1f");
    return i < 0 ? [] : [{ path: rec.slice(0, i), text: rec.slice(i + 1) }];
  });
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null);
const lines = (text: string): Json[] => text.split("\n").flatMap((l) => { try { const o = l ? obj(JSON.parse(l)) : null; return o ? [o] : []; } catch { return []; } });
const json = (text: string): Json | null => { try { return obj(JSON.parse(text)); } catch { return null; } };
const time = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" ? Date.parse(v) || 0 : 0);
const texts = (c: unknown): string[] =>
  typeof c === "string" ? [c] : Array.isArray(c) ? c.flatMap((x) => { const o = obj(x); return o && (o.type === "text" || o.type === "input_text" || o.type === "output_text") && typeof o.text === "string" ? [o.text] : []; }) : [];
function arg(a: unknown): string {
  if (typeof a === "string") { const raw = a; try { a = JSON.parse(raw); } catch { return raw.split("\n")[0]!.slice(0, 80); } }
  const o = obj(a) ?? {};
  const v = o.file_path ?? o.path ?? o.filePath ?? o.command ?? o.cmd ?? o.pattern ?? o.query ?? o.url ?? "";
  return (Array.isArray(v) ? v.join(" ") : String(v)).split("\n")[0]!.slice(0, 80);
}

/** The turns in what COLLECT printed for `cli`: the last 30, a few words each. */
export function readSession(cli: CliId, out: string): SessionRead {
  const turns: SessionTurn[] = [];
  let cur: SessionTurn | null = null;
  const user = (t: string, at: number) => { t = t.trim(); if (!t || t.startsWith("<")) return; cur = { user: t.slice(0, 600), did: [], reply: "", at }; turns.push(cur); };
  const reply = (t: string, at: number) => { if (cur && t.trim()) { cur.reply = t.trim().slice(0, 800); cur.at = at || cur.at; } };
  const tool = (name: unknown, a: unknown, at: number) => { if (cur && cur.did.length < 30) { cur.did.push(`${String(name)} ${arg(a)}`.trim()); cur.at = at || cur.at; } };
  const files = splitFiles(out);
  let session = "";
  if (cli === "opencode") {
    const id = files.find((f) => f.path === "session");
    if (!id) return { session: "", turns: [] };
    session = id.text;
    // Each message's file, then its parts' files: grouped, then in the order the messages were made.
    const msgs: { m: Json; parts: Json[] }[] = [];
    for (const f of files.slice(1)) {
      const o = json(f.text);
      if (!o) continue;
      if (f.path.includes("/message/")) msgs.push({ m: o, parts: [] });
      else msgs.at(-1)?.parts.push(o);
    }
    msgs.sort((a, b) => time(obj(a.m.time)?.created) - time(obj(b.m.time)?.created));
    for (const { m, parts } of msgs) {
      const at = time(obj(m.time)?.created);
      for (const o of parts) {
        if (o.type === "text" && !o.synthetic && typeof o.text === "string") (m.role === "user" ? user : reply)(o.text, at);
        else if (o.type === "tool" && m.role === "assistant") tool(o.tool, obj(o.state)?.input, at);
      }
    }
  } else {
    const f = files[0];
    if (!f) return { session: "", turns: [] };
    session = f.path;
    for (const o of lines(f.text)) {
      const at = time(o.timestamp);
      if (cli === "claude") {
        if (o.isMeta || o.isSidechain) continue;
        const c = obj(o.message)?.content;
        if (o.type === "user") texts(c).forEach((t) => user(t, at));
        if (o.type === "assistant" && Array.isArray(c)) for (const x of c.map(obj)) { if (x?.type === "text" && typeof x.text === "string") reply(x.text, at); else if (x?.type === "tool_use") tool(x.name, x.input, at); }
      } else if (cli === "pi") {
        const m = obj(o.message);
        if (o.type !== "message" || !m) continue;
        if (m.role === "user") texts(m.content).forEach((t) => user(t, at));
        if (m.role === "assistant" && Array.isArray(m.content)) for (const x of m.content.map(obj)) { if (x?.type === "text" && typeof x.text === "string") reply(x.text, at); else if (x?.type === "toolCall") tool(x.name, x.arguments, at); }
      } else {
        const p = obj(o.payload) ?? {};
        if (o.type !== "response_item") continue;
        if (p.type === "message" && p.role === "user") texts(p.content).forEach((t) => user(t, at));
        if (p.type === "message" && p.role === "assistant") texts(p.content).forEach((t) => reply(t, at));
        if (p.type === "function_call" || p.type === "custom_tool_call" || p.type === "local_shell_call") tool(p.name || "shell", p.arguments ?? p.input ?? obj(p.action)?.command, at);
      }
    }
  }
  return { session, turns: turns.slice(-30) };
}
