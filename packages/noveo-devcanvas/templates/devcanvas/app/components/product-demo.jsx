import { Check, ChevronDown, FileCode2, GitBranch, MoreHorizontal, Play, Search, Sparkles } from "lucide-react";
import { WindowDots } from "./ui";

const files = ["app", "components", "lib", "tests"];

export default function ProductDemo() {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-line bg-panel shadow-window sm:rounded-3xl">
      <div className="flex h-12 items-center justify-between border-b border-line bg-panel px-4 sm:px-5">
        <div className="flex items-center gap-4">
          <WindowDots />
          <div className="hidden items-center gap-2 text-xs text-muted sm:flex"><GitBranch className="size-3.5" /> main <ChevronDown className="size-3" /></div>
        </div>
        <div className="flex items-center gap-2 rounded-md border border-line bg-editor px-3 py-1.5 font-mono text-[10px] text-muted"><Search className="size-3" /> devcanvas / web-app</div>
        <MoreHorizontal className="size-4 text-muted" />
      </div>

      <div className="grid min-h-[390px] grid-cols-[48px_1fr] sm:min-h-[450px] sm:grid-cols-[180px_1fr_280px] lg:grid-cols-[200px_1fr_310px]">
        <aside className="border-r border-line bg-editor/70 p-2.5 sm:p-4">
          <div className="mb-5 hidden items-center justify-between sm:flex"><span className="font-mono text-[10px] tracking-wider text-muted uppercase">Explorer</span><MoreHorizontal className="size-3.5" /></div>
          <div className="flex flex-col gap-1">
            {files.map((file, index) => (
              <div key={file} className={`flex items-center justify-center gap-2 rounded-md px-2 py-2 text-xs sm:justify-start ${index === 0 ? "bg-panel text-ink shadow-sm" : "text-muted"}`}>
                <FileCode2 className="size-4 shrink-0" /><span className="hidden sm:inline">{file}</span>
              </div>
            ))}
          </div>
          <div className="mt-8 hidden border-t border-line pt-4 sm:block">
            <p className="mb-3 font-mono text-[10px] tracking-wider text-muted uppercase">Tasks</p>
            {["Map user flow", "Build settings UI", "Add test coverage"].map((task, index) => <div key={task} className="mb-2 flex items-center gap-2 text-[11px] text-muted"><span className={`size-1.5 rounded-full ${index === 2 ? "bg-accent pulse-dot" : "bg-success"}`} />{task}</div>)}
          </div>
        </aside>

        <div className="min-w-0 bg-editor">
          <div className="flex h-10 items-end border-b border-line bg-panel px-3">
            <div className="flex h-full items-center gap-2 border-b-2 border-accent px-3 text-[11px]"><FileCode2 className="size-3.5 text-accent" /> settings.tsx</div>
            <div className="hidden h-full items-center gap-2 px-3 text-[11px] text-muted sm:flex"><FileCode2 className="size-3.5" /> settings.test.tsx</div>
          </div>
          <div className="code-scroll overflow-hidden p-3 font-mono text-[9px] leading-[2] sm:p-5 sm:text-[11px]">
            <CodeLine n="1"><span className="text-accent">import</span> {"{ useState }"} <span className="text-accent">from</span> <span className="text-success">&quot;react&quot;</span>;</CodeLine>
            <CodeLine n="2" />
            <CodeLine n="3"><span className="text-accent">export function</span> <span className="text-ink">WorkspaceSettings</span>() {"{"}</CodeLine>
            <CodeLine n="4">{"  const [saved, setSaved] = useState(false);"}</CodeLine>
            <CodeLine n="5" />
            <CodeLine n="6">{"  return ("}</CodeLine>
            <CodeLine n="7">{"    <section aria-label=\"Workspace settings\">"}</CodeLine>
            <CodeLine n="8">{"      <Preferences onSave={() => setSaved(true)} />"}</CodeLine>
            <CodeLine n="9" addition>{"      {saved && <SaveConfirmation />}"}</CodeLine>
            <CodeLine n="10">{"    </section>"}</CodeLine>
            <CodeLine n="11">{"  );"}</CodeLine>
            <CodeLine n="12">{"}"}</CodeLine>
          </div>
          <div className="mx-3 mb-3 rounded-lg border border-line bg-panel p-3 sm:mx-5 sm:mb-5">
            <div className="flex items-center justify-between text-[10px] sm:text-xs"><span className="flex items-center gap-2"><span className="size-2 rounded-full bg-success" /> Checks complete</span><span className="font-mono text-muted">4 passed · 0 failed</span></div>
          </div>
        </div>

        <aside className="hidden flex-col border-l border-line bg-panel sm:flex">
          <div className="flex h-10 items-center justify-between border-b border-line px-4"><span className="flex items-center gap-2 text-xs font-medium"><Sparkles className="size-3.5 text-accent" /> Agent</span><span className="rounded bg-editor px-1.5 py-0.5 font-mono text-[9px] text-muted">RUNNING</span></div>
          <div className="flex flex-1 flex-col gap-4 p-4 text-[11px] leading-5">
            <div className="self-end rounded-xl rounded-br-sm bg-editor px-3 py-2 text-muted">Add a confirmation after preferences are saved.</div>
            <div className="flex gap-2.5"><span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md bg-accent/10 text-accent"><Sparkles className="size-3" /></span><p className="text-muted">I found the settings component and its tests. I’ll add the confirmation and cover both states.</p></div>
            <div className="space-y-2 rounded-xl border border-line bg-editor/60 p-3">
              {["Read settings.tsx", "Update component", "Add interaction tests"].map((item, index) => <div key={item} className="flex items-center gap-2 text-[10px] text-muted"><span className={`grid size-4 place-items-center rounded-full ${index < 2 ? "bg-success/10 text-success" : "border border-line"}`}>{index < 2 && <Check className="size-2.5" />}</span>{item}{index === 2 && <span className="ml-auto size-1.5 rounded-full bg-accent pulse-dot" />}</div>)}
            </div>
          </div>
          <div className="m-3 flex items-center justify-between rounded-xl border border-line bg-editor px-3 py-2.5 text-[10px] text-muted">Ask for a change…<Play className="size-3.5 text-accent" /></div>
        </aside>
      </div>
    </div>
  );
}

function CodeLine({ n, children, addition = false }) {
  return <div className={`-mx-2 flex min-w-max gap-4 rounded px-2 ${addition ? "bg-addition text-success" : "text-muted"}`}><span className="w-4 select-none text-right text-muted">{n}</span><span>{children || " "}</span></div>;
}
