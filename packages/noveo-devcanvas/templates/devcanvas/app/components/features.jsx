import { ArrowRight, Bot, Check, CheckCircle2, Database, FileText, GitBranch, Globe2, Layers3, MessageSquare, Plug2, ShieldCheck, Sparkles, TerminalSquare, Zap } from "lucide-react";
import Reveal from "./reveal";
import { SectionHeading, WindowDots } from "./ui";

export default function Features() {
  return (
    <section id="features" className="mx-auto max-w-6xl scroll-mt-24 px-5 py-24 sm:px-8 sm:py-32">
      <Reveal><SectionHeading eyebrow="One thoughtful workspace" title={<>From first prompt to <span className="text-accent">final review.</span></>} description="DevCanvas brings planning, implementation and verification together, so your team can move quickly without losing the thread." /></Reveal>

      <div className="mt-16 grid gap-5 lg:grid-cols-2">
        <Reveal className="h-full" delay={1}><FeatureCard icon={TerminalSquare} label="START WITH CONTEXT" title="Your repository, understood" description="Connect a repo and let your agent map the architecture, scripts and conventions before it suggests a plan." visual={<TerminalVisual />} /></Reveal>
        <Reveal className="h-full" delay={2}><FeatureCard icon={GitBranch} label="REVIEW WITH CLARITY" title="Every edit stays visible" description="Read focused diffs with the reasoning beside them. Accept a change, ask for another pass or take over at any point." visual={<DiffVisual />} /></Reveal>
        <Reveal className="h-full" delay={1}><FeatureCard icon={Plug2} label="BRING YOUR OWN STACK" title="The tools you already use" description="Give agents access to the right docs, tickets, databases and deployment tools through flexible integrations." visual={<IntegrationsVisual />} /></Reveal>
        <Reveal className="h-full" delay={2}><FeatureCard icon={Bot} label="MAKE PROGRESS IN PARALLEL" title="One goal, several capable agents" description="Split independent tasks across focused agents and follow each plan, tool call and check from one calm timeline." visual={<AgentsVisual />} /></Reveal>
      </div>
    </section>
  );
}

function FeatureCard({ icon: Icon, label, title, description, visual }) {
  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-panel transition duration-300 hover:border-accent/35 hover:shadow-[0_20px_70px_-45px_var(--accent)]">
      <div className="relative flex h-[300px] items-center justify-center overflow-hidden border-b border-line bg-editor/65 p-7 sm:h-[330px] sm:p-10">
        <div className="absolute inset-0 hero-grid opacity-45" aria-hidden="true" />
        <div className="relative w-full transition duration-500 group-hover:-translate-y-1">{visual}</div>
      </div>
      <div className="flex flex-col gap-3 p-7 sm:p-8">
        <div className="mb-2 flex items-center gap-2 font-mono text-[10px] tracking-[0.13em] text-accent"><Icon className="size-4" />{label}</div>
        <h3 className="text-2xl font-medium tracking-[-0.04em]">{title}</h3>
        <p className="max-w-md text-sm leading-6 text-muted">{description}</p>
      </div>
    </article>
  );
}

function TerminalVisual() {
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-panel shadow-window">
      <div className="flex h-10 items-center gap-3 border-b border-line px-4"><WindowDots /><span className="font-mono text-[9px] text-muted">devcanvas — zsh</span></div>
      <div className="space-y-2.5 p-5 font-mono text-[10px] leading-5 sm:text-xs">
        <p><span className="text-accent">❯</span> devcanvas connect northstar/web</p>
        <p className="text-muted">Reading project instructions…</p>
        <p className="text-muted">Mapping 148 source files…</p>
        <p className="flex items-center gap-2 text-success"><Check className="size-3.5" /> Workspace ready in 8.4s</p>
        <div className="mt-4 border-t border-line pt-4 text-muted"><span className="text-accent">Next:</span> Describe what you want to build.</div>
      </div>
    </div>
  );
}

function DiffVisual() {
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-panel shadow-window">
      <div className="flex h-10 items-center justify-between border-b border-line px-4"><span className="flex items-center gap-2 text-[11px]"><FileText className="size-3.5 text-muted" />use-session.ts</span><span className="font-mono text-[9px] text-muted">+12 −4</span></div>
      <div className="p-4 font-mono text-[9px] leading-6 sm:text-[10px]">
        <p className="text-muted">export function useSession() {"{"}</p>
        <p className="-mx-2 bg-deletion px-2 text-danger">- const session = cache.get(key);</p>
        <p className="-mx-2 bg-addition px-2 text-success">+ const session = await store.find(key);</p>
        <p className="-mx-2 bg-addition px-2 text-success">+ if (!session) return null;</p>
        <p className="text-muted">&nbsp;return {`{ session, refresh }`};</p>
        <p className="text-muted">{"}"}</p>
      </div>
      <div className="flex items-center justify-between border-t border-line px-4 py-3"><span className="flex items-center gap-1.5 text-[10px] text-success"><CheckCircle2 className="size-3.5" /> 6 tests passed</span><span className="rounded-full bg-ink px-3 py-1.5 text-[10px] font-medium text-canvas">Apply change</span></div>
    </div>
  );
}

function IntegrationsVisual() {
  const items = [
    { icon: GitBranch, name: "GitHub", note: "Repositories" },
    { icon: MessageSquare, name: "Linear", note: "Issues" },
    { icon: Database, name: "Postgres", note: "Data" },
    { icon: Globe2, name: "Vercel", note: "Deployments" },
    { icon: FileText, name: "Notion", note: "Knowledge" },
    { icon: Layers3, name: "Slack", note: "Updates" },
  ];
  return (
    <div id="integrations" className="grid scroll-mt-32 grid-cols-2 gap-2.5 sm:grid-cols-3">
      {items.map(({ icon: Icon, name, note }) => <div key={name} className="flex min-h-[86px] flex-col justify-between rounded-xl border border-line bg-panel p-3.5 shadow-sm"><Icon className="size-5 text-muted" /><div><p className="text-xs font-medium">{name}</p><p className="mt-0.5 text-[10px] text-muted">{note}</p></div></div>)}
      <div className="col-span-2 flex items-center justify-center gap-2 rounded-full border border-dashed border-line py-2.5 text-[10px] text-muted sm:col-span-3"><Plug2 className="size-3.5 text-accent" /> Plus any MCP server</div>
    </div>
  );
}

function AgentsVisual() {
  const agents = [
    { icon: Sparkles, name: "Product agent", task: "Building usage settings", progress: "78%", color: "bg-accent" },
    { icon: ShieldCheck, name: "Review agent", task: "Checking access controls", progress: "100%", color: "bg-success" },
    { icon: Zap, name: "Test agent", task: "Adding interaction tests", progress: "54%", color: "bg-accent" },
  ];
  return (
    <div className="space-y-2.5">
      {agents.map(({ icon: Icon, name, task, progress, color }) => <div key={name} className="rounded-xl border border-line bg-panel p-4 shadow-sm"><div className="flex items-center gap-3"><span className="grid size-8 place-items-center rounded-lg bg-editor text-muted"><Icon className="size-4" /></span><div className="min-w-0 flex-1"><p className="text-xs font-medium">{name}</p><p className="mt-0.5 truncate text-[10px] text-muted">{task}</p></div><span className="font-mono text-[9px] text-muted">{progress}</span></div><div className="mt-3 h-1 overflow-hidden rounded-full bg-editor"><div className={`h-full rounded-full ${color}`} style={{ width: progress }} /></div></div>)}
    </div>
  );
}

export function Momentum() {
  const stats = [
    { value: "12 hrs", label: "saved per engineer each week", note: "Less setup, searching and repetitive implementation." },
    { value: "42%", label: "fewer review cycles", note: "Clear plans and project context catch issues earlier." },
    { value: "3.2×", label: "more prototypes shipped", note: "Explore a promising idea without derailing the roadmap." },
  ];
  return (
    <section id="about" className="border-y border-line bg-panel/55">
      <div className="mx-auto max-w-6xl scroll-mt-24 px-5 py-24 sm:px-8 sm:py-32">
        <Reveal><SectionHeading eyebrow="Room for the real work" title={<>Less routine. <span className="text-accent">More momentum.</span></>} description="Let agents handle the predictable parts while your team stays focused on product decisions, architecture and the details customers notice." /></Reveal>
        <div className="mt-16 grid gap-px overflow-hidden rounded-2xl border border-line bg-line md:grid-cols-3">
          {stats.map((stat, index) => <Reveal key={stat.value} delay={index + 1} className="h-full"><div className="flex h-full flex-col bg-panel p-7 sm:p-9"><span className="text-5xl font-medium tracking-[-0.06em] text-accent">{stat.value}</span><h3 className="mt-5 text-base font-medium">{stat.label}</h3><p className="mt-2 text-sm leading-6 text-muted">{stat.note}</p></div></Reveal>)}
        </div>
        <Reveal className="mt-8"><a href="#workflow" className="group inline-flex items-center gap-2 text-sm font-medium text-ink">See the workflow <ArrowRight className="size-4 transition group-hover:translate-x-1" /></a></Reveal>
      </div>
    </section>
  );
}
