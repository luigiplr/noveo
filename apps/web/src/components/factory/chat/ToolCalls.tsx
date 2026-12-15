// The Chat's tool calls: each as a compact row that opens to its input and result, a sub-agent's
// steps as they happen, and a run of four or more steps folded to one line.
import { useState, type PropsWithChildren } from "react";
import { MessagePrimitive, groupPartByType, useAuiState, type ToolCallMessagePartProps } from "@assistant-ui/react";
import Bot from "lucide-react/icons/bot";
import ArrowDownUp from "lucide-react/icons/arrow-down-up";
import Camera from "lucide-react/icons/camera";
import Check from "lucide-react/icons/check";
import ChevronRight from "lucide-react/icons/chevron-right";
import Compass from "lucide-react/icons/compass";
import Copy from "lucide-react/icons/copy";
import Eye from "lucide-react/icons/eye";
import FilePen from "lucide-react/icons/file-pen";
import FileText from "lucide-react/icons/file-text";
import FolderTree from "lucide-react/icons/folder-tree";
import ImagePlus from "lucide-react/icons/image-plus";
import GitCompare from "lucide-react/icons/git-compare";
import GitPullRequest from "lucide-react/icons/git-pull-request";
import History from "lucide-react/icons/rotate-ccw-clock";
import Split from "lucide-react/icons/split";
import Keyboard from "lucide-react/icons/keyboard";
import ListChecks from "lucide-react/icons/list-checks";
import MousePointer2 from "lucide-react/icons/mouse-pointer-2";
import MousePointerClick from "lucide-react/icons/mouse-pointer-click";
import Accessibility from "lucide-react/icons/accessibility";
import Database from "lucide-react/icons/database";
import ShieldCheck from "lucide-react/icons/shield-check";
import ScanEye from "lucide-react/icons/scan-eye";
import SquareDashedMousePointer from "lucide-react/icons/square-dashed-mouse-pointer";
import MessagesSquare from "lucide-react/icons/messages-square";
import SquareTerminal from "lucide-react/icons/square-terminal";
import Stethoscope from "lucide-react/icons/stethoscope";
import TextCursorInput from "lucide-react/icons/text-cursor-input";
import TextSearch from "lucide-react/icons/text-search";
import Wrench from "lucide-react/icons/wrench";
import X from "lucide-react/icons/x";
import { Button } from "@/components/ui/button";
import { StatusDot } from "@/components/ui/status-dot";
import { cn } from "@/ui/utils";
import { useCopy } from "./Markdown";
import { PluginSuggestion } from "./PluginSuggestion";
import type { ToolArtifact } from "./runtime";
import { Thought } from "./Thought";

const TOOL_ICON: Record<string, typeof FilePen> = {
  write_file: FilePen,
  edit_file: FilePen,
  read_file: FileText,
  list_files: FolderTree,
  check_preview: Eye,
  diagnostics: Stethoscope,
  diff_since: GitCompare,
  directions: Split,
  restore: History,
  get_selection: SquareDashedMousePointer,
  list_comments: MessagesSquare,
  reply_to_comment: MessagesSquare,
  add_comment: MessagesSquare,
  db_schema: Database,
  db_query: Database,
  migrate: Database,
  query_data: Database,
  query_sqlite: Database,
  generate_image: ImagePlus,
  design_review: ScanEye,
  audit_page: Accessibility,
  security_check: ShieldCheck,
  open_pull_request: GitPullRequest,
  check_everything: ListChecks,
  run: SquareTerminal,
  // fx's own tools, in turns run in the fx terminal
  bash: SquareTerminal,
  edit: FilePen,
  glob: FolderTree,
  glob_files: FolderTree,
  grep: TextSearch,
  grep_files: TextSearch,
  // v0id-browser (src/mcp/browserServer.ts)
  get_window_state: Camera,
  click: MousePointerClick,
  type_text: Keyboard,
  press_key: Keyboard,
  set_value: TextCursorInput,
  scroll: ArrowDownUp,
  move_cursor: MousePointer2,
  navigate: Compass,
  browser: MousePointer2,
};
/** A tool's own name, without an MCP server's prefix. */
const bare = (name: string) => name.replace(/^.*(__|\.)/, "");

const byType = groupPartByType({ reasoning: ["group-steps"], "tool-call": ["group-steps"] });
/** Thinking and tool calls side by side are one run of steps; a suggested plugin stays out, so a folded run never hides it. */
export const groupSteps = (...[part, ctx]: Parameters<typeof byType>): readonly "group-steps"[] | null =>
  part.type === "tool-call" && bare(part.toolName) === "suggest_plugin" ? null : byType(part, ctx);

/**
 * A run of steps (thinking and tool calls). Four or more tool calls fold to one line; while
 * the model thinks inside a folded run, that thought still shows under the line.
 */
export function StepGroup({ indices, children }: PropsWithChildren<{ indices: readonly number[] }>) {
  const summary = useAuiState((s) => {
    const counts = new Map<string, number>();
    let n = 0, errors = 0;
    for (const i of indices) {
      const p = s.message.parts[i];
      if (p?.type !== "tool-call") continue;
      n++;
      counts.set(bare(p.toolName), (counts.get(bare(p.toolName)) ?? 0) + 1);
      if (p.isError) errors++;
    }
    return JSON.stringify([n, [...counts], errors]);
  });
  const lastIndex = indices.at(-1) ?? -1;
  const thinking = useAuiState((s) => {
    const p = s.message.parts[lastIndex];
    return p?.type === "reasoning" && p.status?.type === "running";
  });
  const [n, counts, errors] = JSON.parse(summary) as [number, [string, number][], number];
  const [open, setOpen] = useState<boolean | null>(null);
  if (n < 4) return <div className="flex flex-col">{children}</div>;
  const shown = open ?? false;
  return (
    <div className="flex flex-col">
      <button
        type="button"
        onClick={() => setOpen(!shown)}
        aria-expanded={shown}
        className="group flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
      >
        <Wrench className="size-3.5 shrink-0 opacity-70" />
        <span className="shrink-0 font-medium text-foreground/80">{n} steps</span>
        <span className="min-w-0 flex-1 truncate">{counts.map(([k, c]) => (c > 1 ? `${k} ×${c}` : k)).join(", ")}</span>
        {errors > 0 && <span className="shrink-0 text-destructive">{errors} failed</span>}
        <ChevronRight className={cn("size-3.5 shrink-0 opacity-60 transition-transform", shown && "rotate-90")} />
      </button>
      {shown && <div className="mt-0.5 ml-[0.85rem] flex flex-col border-l pl-1.5">{children}</div>}
      {!shown && thinking && <MessagePrimitive.PartByIndex index={lastIndex} components={{ Reasoning: Thought }} />}
    </div>
  );
}

/** A sub-agent (spawn_agent): its task, live while it works (its current step), then its steps and report on a click. */
function SubAgentRow({ args, result, a }: { args: unknown; result: unknown; a: ToolArtifact }) {
  const [open, setOpen] = useState(false);
  const desc = String((args as { description?: string })?.description ?? "sub-agent");
  const steps = a.steps ?? [];
  const now = [...steps].reverse().find((s) => s.state === "run");
  const report = typeof result === "string" ? result : "";
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="group flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs text-muted-foreground transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
      >
        {a.state === "run" ? (
          <span className="relative flex size-3.5 shrink-0 items-center justify-center"><span className="absolute size-2 animate-ping rounded-full bg-agent/50" /><StatusDot tone="agent" /></span>
        ) : (
          <Bot className="size-3.5 shrink-0 opacity-70" />
        )}
        <span className="shrink-0 font-medium text-foreground/85">{desc}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-2xs">
          {a.state === "run" ? (now ? `${bare(now.name)} ${now.arg}` : "starting…") : `${steps.length} step${steps.length === 1 ? "" : "s"}`}
        </span>
        {a.state === "done" && <Check className="size-3.5 shrink-0 text-ok" aria-label="done" />}
        {a.state === "error" && <X className="size-3.5 shrink-0 text-destructive" aria-label="failed" />}
        <ChevronRight className={cn("size-3 shrink-0 opacity-0 transition group-hover:opacity-60", open && "rotate-90 opacity-60")} />
      </button>
      {open && (
        <div className="mt-1 mb-2 ml-[0.85rem] space-y-2 border-l pl-3">
          {steps.map((s) => (
            <div key={s.id} className="flex items-center gap-2 font-mono text-2xs text-muted-foreground">
              <span className="shrink-0 text-foreground/80">{bare(s.name)}</span>
              <span className="min-w-0 flex-1 truncate">{s.arg}</span>
              {s.state === "error" && <X className="size-3 shrink-0 text-destructive" />}
            </div>
          ))}
          {report && <Block label={a.state === "error" ? "Error" : "Report"} text={report} tone={a.state === "error" ? "error" : undefined} />}
        </div>
      )}
    </div>
  );
}

export function ToolRow({ toolName, args, result, artifact }: ToolCallMessagePartProps) {
  const a = (artifact ?? { arg: "", state: "done" }) as ToolArtifact;
  const [open, setOpen] = useState(false);
  if (bare(toolName) === "spawn_agent") return <SubAgentRow args={args} result={result} a={a} />;
  // The checklist shows above the chat box (TodoCard), not as a step.
  if (bare(toolName) === "update_todos") return null;
  // A step that runs shows as the reply's live status line (Step) until it is done.
  if (a.state === "run") return null;
  if (bare(toolName) === "suggest_plugin" && a.state === "done") return <PluginSuggestion args={args} />;
  const Icon = TOOL_ICON[bare(toolName)] ?? Wrench;
  const detail = typeof result === "string" ? result : result === undefined ? "" : JSON.stringify(result, null, 2);
  const input = args && Object.keys(args).length ? (args as Record<string, unknown>) : null;
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="group flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left font-mono text-2xs text-muted-foreground transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
      >
        <Icon className="size-3.5 shrink-0 opacity-70" />
        <span className="shrink-0 text-foreground/85">{bare(toolName)}</span>
        <span className="min-w-0 flex-1 truncate">{a.arg}</span>
        {a.state === "done" && <Check className="size-3.5 shrink-0 text-ok" aria-label="done" />}
        {a.state === "error" && <X className="size-3.5 shrink-0 text-destructive" aria-label="failed" />}
        <ChevronRight className={cn("size-3 shrink-0 opacity-0 transition group-hover:opacity-60 group-focus-visible:opacity-60", open && "rotate-90 opacity-60")} />
      </button>
      {a.image && !open && (
        <button type="button" onClick={() => setOpen(true)} className="mt-1 mb-1.5 ml-7 block overflow-hidden rounded-lg border bg-muted shadow-xs transition hover:border-foreground/25" aria-label="Open screenshot">
          <img src={a.image} alt="Screenshot of the preview" className="h-28 w-auto object-cover object-top" />
        </button>
      )}
      {open && (
        <div className="mt-1 mb-2 ml-7 space-y-2">
          {a.image && (
            <a href={a.image} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border">
              <img src={a.image} alt="Screenshot of the preview" className="w-full" />
            </a>
          )}
          {input && <Block label="Input" text={formatArgs(input)} />}
          {detail && <Block label={a.state === "error" ? "Error" : "Result"} text={detail} tone={a.state === "error" ? "error" : undefined} />}
        </div>
      )}
    </div>
  );
}

function formatArgs(args: Record<string, unknown>): string {
  return Object.entries(args).map(([k, v]) => {
    const s = typeof v === "string" ? v : JSON.stringify(v);
    return s.includes("\n") ? `${k}:\n${s}` : `${k}: ${s}`;
  }).join("\n");
}

function Block({ label, text, tone }: { label: string; text: string; tone?: "error" }) {
  const { copied, copy } = useCopy();
  return (
    <div className="overflow-hidden rounded-lg border bg-surface">
      <div className="flex items-center border-b px-3 py-1 text-2xs text-muted-foreground">
        <span>{label}</span>
        <Button type="button" variant="ghost" size="icon-xs" onClick={() => copy(text)} className="-my-0.5 ml-auto size-5 hover:text-foreground" aria-label={`Copy ${label.toLowerCase()}`}>
          {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
        </Button>
      </div>
      <pre className={cn("max-h-64 overflow-auto px-3 py-2 font-mono text-2xs leading-relaxed whitespace-pre-wrap", tone === "error" ? "text-destructive" : "text-muted-foreground")}>{text}</pre>
    </div>
  );
}
