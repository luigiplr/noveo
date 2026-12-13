// The terminal under the working scene: this turn's commands and tool calls as shell lines. The
// scene draws it in points (paneTerminal.ts) in the box this leaves ([data-scene-term]); without
// WebGL, PaneScene shows the same lines as text (TermText). It reads the transcript's tool items,
// so it shows what the chat shows, never more.
import { useMemo } from "react";
import { useFactory, type ChatItem } from "@/ui/factory";
import { cn } from "@/ui/utils";

type Tool = Extract<ChatItem, { kind: "tool" }>;

/** One line: a call (`prompt`), or a line of the last call's output. */
export type TermLine = { key: string; text: string; tone: "run" | "last" | "old" | "error" | "out"; prompt: boolean };

/** Calls kept; the scene shows as many of the newest as fit. */
const CALLS = 6;

/** A tool call as the command a person would type for it. */
function commandOf(t: Tool): string {
  const i = t.input ?? {};
  const s = (k: string) => String(i[k] ?? "").replace(/\s+/g, " ").trim();
  const arg = t.arg.replace(/\s+/g, " ").trim();
  switch (t.name) {
    case "run": return s("command") || arg;
    case "list_files": return `ls ${s("path") || "."}`;
    case "read_file": return `cat ${s("path")}`;
    case "write_file": return `write ${s("path")}`;
    case "edit_file": return `edit ${s("path")}`;
    case "check_preview": return `check ${s("path") || "/"}`;
    case "web_fetch": return `fetch ${s("url")}`;
    case "web_search": return `search "${s("query") || (Array.isArray(i.queries) ? (i.queries as unknown[]).join('", "') : "")}"`;
    case "get_web_content": return `read ${s("id")}${s("find") ? ` for "${s("find")}"` : ""}`;
    case "search_docs": return `docs "${s("query")}"`;
    case "spawn_agent": return `agent "${s("description")}"`;
    case "ask_user": return "ask";
    default: return `${t.name.replace(/_/g, "-")}${arg ? ` ${arg}` : ""}`;
  }
}

export function termLines(chat: ChatItem[]): TermLine[] {
  let from = 0;
  for (let k = chat.length - 1; k >= 0; k--) if (chat[k].kind === "user") { from = k + 1; break; }
  const tools = chat.slice(from).filter((c): c is Tool => c.kind === "tool").slice(-CALLS);
  const last = tools.at(-1);
  const out: TermLine[] = tools.map((t) => ({
    key: `c${t.id}`, text: commandOf(t), prompt: true,
    tone: t.state === "run" ? "run" : t.state === "error" ? "error" : t === last ? "last" : "old",
  }));
  // A finished command or listing: the last two lines it printed.
  if (last && last.state !== "run" && (last.name === "run" || last.name === "list_files") && last.detail) {
    last.detail.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).slice(-2)
      .forEach((text, k) => out.push({ key: `o${last.id}:${k}`, text, tone: "out", prompt: false }));
  }
  return out;
}

export function useTermLines(): TermLine[] {
  const chat = useFactory((s) => s.chat);
  return useMemo(() => termLines(chat), [chat]);
}

/** The room the terminal is drawn in. */
export function WorkTerminal({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <div data-scene-term className={className} style={style} />;
}

/** Without WebGL: the same lines as text. */
export function TermText({ lines, style }: { lines: TermLine[]; style: React.CSSProperties }) {
  if (!lines.length) return null;
  return (
    <div className="absolute flex flex-col justify-end overflow-hidden rounded-[10px] border border-dashed border-foreground/25 px-3.5 py-3 font-mono text-[12.5px] leading-[20px]" style={style}>
      {lines.map((l, k) => (
        <div key={l.key} className={cn("flex min-w-0 gap-2", l.tone !== "run" && l.tone !== "last" && "text-muted-foreground")} style={{ opacity: l.tone === "run" || l.tone === "last" || l.tone === "out" ? 1 : Math.max(0.55, 1 - 0.1 * lines.slice(k + 1).filter((x) => x.prompt).length) }}>
          <span className={cn("w-2.5 shrink-0", l.tone === "error" ? "text-destructive" : "text-agent", !l.prompt && "invisible")}>$</span>
          <span className="min-w-0 truncate">{l.text}</span>
        </div>
      ))}
    </div>
  );
}
