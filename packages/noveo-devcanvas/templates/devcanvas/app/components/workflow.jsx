"use client";

import { useState } from "react";
import { ArrowRight, Check, CheckCircle2, ChevronRight, FileText, GitBranch, MessageSquare, Plug2, Search, ShieldCheck, Sparkles } from "lucide-react";
import { steps } from "../content";
import Reveal from "./reveal";
import { SectionHeading, WindowDots } from "./ui";

export default function Workflow() {
  const [active, setActive] = useState(0);

  return (
    <section id="workflow" className="mx-auto max-w-6xl scroll-mt-24 px-5 py-24 sm:px-8 sm:py-32">
      <Reveal><SectionHeading eyebrow="A workflow you can see" title={<>Connect. Create. <span className="text-accent">Ship.</span></>} description="Start with your real project and keep the plan, code and checks in view from beginning to end." /></Reveal>
      <div className="mt-16 grid items-start gap-6 lg:grid-cols-[0.85fr_1.3fr] lg:gap-12">
        <Reveal className="flex flex-col gap-2" delay={1}>
          {steps.map((step, index) => {
            const selected = active === index;
            return (
              <button key={step.id} type="button" onClick={() => setActive(index)} aria-label={step.title} aria-pressed={selected} className={`group relative rounded-2xl border p-5 text-left transition-all sm:p-6 ${selected ? "border-line bg-panel shadow-sm" : "border-transparent hover:bg-panel/60"}`}>
                <div className="flex items-start gap-4">
                  <span className={`mt-0.5 font-mono text-xs ${selected ? "text-accent" : "text-muted"}`}>{step.number}</span>
                  <div>
                    <h3 className={`text-lg font-medium tracking-[-0.025em] ${selected ? "text-ink" : "text-muted"}`}>{step.title}</h3>
                    <div className={`grid transition-all duration-300 ${selected ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}><div className="overflow-hidden"><p className="pt-3 text-sm leading-6 text-muted">{step.description}</p><span className="mt-4 inline-flex items-center gap-2 text-xs font-medium text-accent">Explore this step <ArrowRight className="size-3.5" /></span></div></div>
                  </div>
                </div>
              </button>
            );
          })}
        </Reveal>
        <Reveal delay={2}><div className="overflow-hidden rounded-2xl border border-line bg-panel shadow-window"><div className="flex h-12 items-center justify-between border-b border-line px-5"><WindowDots /><span className="font-mono text-[10px] text-muted">workspace / {steps[active].id}</span><span className="flex items-center gap-1.5 text-[10px] text-success"><span className="size-1.5 rounded-full bg-success" /> Live</span></div><div key={steps[active].id} className="min-h-[455px] bg-editor/45 p-5 sm:p-8">{active === 0 ? <RepositoryPanel /> : active === 1 ? <ToolsPanel /> : <BuildPanel />}</div></div></Reveal>
      </div>
    </section>
  );
}

function RepositoryPanel() {
  return (
    <div className="mx-auto flex max-w-md flex-col gap-5 pt-3">
      <div><p className="font-mono text-[10px] tracking-wider text-accent uppercase">New workspace</p><h4 className="mt-2 text-xl font-medium tracking-tight">Connect a repository</h4><p className="mt-2 text-xs leading-5 text-muted">Choose the project your agent should work on.</p></div>
      <div className="flex items-center gap-3 rounded-xl border border-accent/50 bg-accent/5 p-4"><span className="grid size-9 place-items-center rounded-lg bg-ink text-canvas"><GitBranch className="size-4" /></span><div className="flex-1"><p className="text-sm font-medium">northstar / web-app</p><p className="mt-1 font-mono text-[10px] text-muted">main · updated 4m ago</p></div><CheckCircle2 className="size-5 text-accent" /></div>
      <div className="flex items-center gap-3 rounded-xl border border-line bg-panel p-4"><span className="grid size-9 place-items-center rounded-lg bg-editor"><GitBranch className="size-4" /></span><div><p className="text-sm">northstar / api</p><p className="mt-1 font-mono text-[10px] text-muted">main · updated 2h ago</p></div></div>
      <div className="rounded-xl border border-line bg-panel p-4"><div className="flex items-center justify-between text-xs"><span>Project scan</span><span className="font-mono text-success">Complete</span></div><div className="mt-3 h-1.5 overflow-hidden rounded-full bg-editor"><div className="progress-bar h-full w-full bg-success" /></div><div className="mt-3 flex justify-between font-mono text-[9px] text-muted"><span>148 files mapped</span><span>8.4 seconds</span></div></div>
    </div>
  );
}

function ToolsPanel() {
  const tools = [{ icon: MessageSquare, name: "Linear", detail: "Issues and project context", enabled: true }, { icon: FileText, name: "Notion", detail: "Specs and team documentation", enabled: true }, { icon: Plug2, name: "Deployment", detail: "Preview URLs and build status", enabled: true }];
  return (
    <div className="mx-auto flex max-w-md flex-col gap-5 pt-3"><div><p className="font-mono text-[10px] tracking-wider text-accent uppercase">Workspace tools</p><h4 className="mt-2 text-xl font-medium tracking-tight">Give the agent useful context</h4><p className="mt-2 text-xs leading-5 text-muted">Access is scoped to this workspace.</p></div><div className="space-y-2.5">{tools.map(({ icon: Icon, name, detail, enabled }) => <div key={name} className="flex items-center gap-3 rounded-xl border border-line bg-panel p-4"><span className="grid size-9 place-items-center rounded-lg bg-editor text-muted"><Icon className="size-4" /></span><div className="flex-1"><p className="text-xs font-medium">{name}</p><p className="mt-1 text-[10px] text-muted">{detail}</p></div><span className={`flex h-5 w-9 items-center rounded-full p-0.5 ${enabled ? "justify-end bg-accent" : "bg-line"}`}><span className="size-4 rounded-full bg-panel shadow-sm" /></span></div>)}</div><div className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-line py-3 text-xs text-muted"><Search className="size-3.5" /> Browse integrations</div></div>
  );
}

function BuildPanel() {
  return (
    <div className="mx-auto flex max-w-md flex-col gap-4"><div className="flex items-center justify-between"><div><p className="font-mono text-[10px] tracking-wider text-accent uppercase">Active run</p><h4 className="mt-2 text-xl font-medium tracking-tight">Build workspace settings</h4></div><span className="rounded-full bg-success/10 px-2.5 py-1 font-mono text-[9px] text-success">CHECKS PASSED</span></div><div className="rounded-xl border border-line bg-panel p-4"><div className="flex gap-2.5"><Sparkles className="mt-0.5 size-4 shrink-0 text-accent" /><p className="text-xs leading-5 text-muted">The plan is complete. I updated the settings form, added save feedback and covered both states with interaction tests.</p></div><div className="mt-4 space-y-2.5 border-t border-line pt-4">{["Read project conventions", "Create focused implementation plan", "Update settings component", "Run unit and interaction tests"].map((item) => <div key={item} className="flex items-center gap-2.5 text-[11px]"><span className="grid size-4 place-items-center rounded-full bg-success/10 text-success"><Check className="size-2.5" /></span>{item}<span className="ml-auto font-mono text-[9px] text-muted">done</span></div>)}</div></div><div className="grid grid-cols-3 gap-2">{[{ value: "4", label: "files changed" }, { value: "+86", label: "additions" }, { value: "12", label: "tests passed" }].map((item) => <div key={item.label} className="rounded-xl border border-line bg-panel p-3 text-center"><p className="text-xl font-medium">{item.value}</p><p className="mt-1 text-[9px] text-muted">{item.label}</p></div>)}</div><div className="flex items-center justify-between rounded-xl bg-ink px-4 py-3 text-xs text-canvas"><span className="flex items-center gap-2"><ShieldCheck className="size-4 text-accent" /> Ready for your review</span><ChevronRight className="size-4" /></div></div>
  );
}
