"use client";

import { useState } from "react";
import { ArrowRight, BarChart3, Bot, Check, CheckCircle2, CirclePlay, Menu, MessageSquare, Moon, MoreHorizontal, Plus, Send, Sparkles, Sun, WandSparkles, Workflow, X, Zap } from "lucide-react";

const features = [
  { icon: MessageSquare, title: "A teammate you can ask", text: "Give Agentflow a goal in everyday language. It asks the useful questions, then coordinates the work across your tools.", tag: "Conversational by default" },
  { icon: BarChart3, title: "Answers with a source", text: "Turn scattered updates into a concise brief with links back to the original tickets, messages and documents.", tag: "Always verifiable" },
  { icon: Zap, title: "Routines that run themselves", text: "Schedule recurring handoffs, reminders and reports. Every run leaves a clear history your team can inspect.", tag: "Quietly reliable" },
];
const plans = [
  { name: "Personal", monthly: 0, text: "For a calmer daily routine.", features: ["2 active automations", "Daily briefing", "3 connected tools", "7-day history"] },
  { name: "Team", monthly: 15, popular: true, text: "For teams that hate status meetings.", features: ["Unlimited automations", "Shared team workspace", "All integrations", "30-day history", "Priority support"] },
  { name: "Business", monthly: 29, text: "For connected departments.", features: ["Everything in Team", "Custom roles and access", "Audit history", "Advanced reporting", "Dedicated onboarding"] },
];
const faqs = [
  ["What can Agentflow do?", "It can prepare briefings, coordinate follow-ups, organize requests and keep recurring workflows moving. You choose the tools it can use and approve any sensitive action."],
  ["Does it replace our project tools?", "No. Agentflow sits across the tools your team already uses, bringing the right context together without forcing another migration."],
  ["Can we review automated actions?", "Yes. Every run includes its inputs, decisions and completed actions. You can require approval for individual steps or entire workflows."],
  ["How does the free plan work?", "Personal is free with two active automations. Team and Business trials run for 14 days and do not require a credit card."],
];

export default function Home() {
  const [menu, setMenu] = useState(false);
  const [yearly, setYearly] = useState(true);
  function theme() { const dark = document.documentElement.classList.toggle("dark"); try { localStorage.setItem("noveo-theme-agent", dark ? "dark" : "light"); } catch {} }
  return <>
    <header className="relative z-40 border-b border-line/70 bg-paper/85 backdrop-blur-xl">
      <div className="shell flex h-20 items-center justify-between">
        <a href="#top" className="flex items-center gap-2.5 font-semibold tracking-tight"><span className="grid size-9 place-items-center rounded-xl bg-brand text-on-brand"><Workflow className="size-5" /></span>Agentflow</a>
        <nav className="hidden items-center gap-8 text-sm text-muted md:flex" aria-label="Main navigation">{[["How it works","#how"],["Features","#features"],["Pricing","#pricing"],["FAQ","#faq"]].map(([l,h])=><a key={h} href={h} className="transition hover:text-ink">{l}</a>)}</nav>
        <div className="flex items-center gap-2"><button type="button" onClick={theme} className="grid size-10 place-items-center rounded-xl border border-line bg-card" aria-label="Toggle color theme"><Sun className="size-4 dark:hidden"/><Moon className="hidden size-4 dark:block"/></button><a href="#pricing" className="btn btn-primary hidden sm:inline-flex">Try Agentflow</a><button type="button" onClick={()=>setMenu(!menu)} className="grid size-10 place-items-center rounded-xl border border-line md:hidden" aria-label="Toggle navigation" aria-expanded={menu}>{menu?<X className="size-5"/>:<Menu className="size-5"/>}</button></div>
      </div>
      {menu&&<nav className="shell card mb-4 flex flex-col p-3 md:hidden">{[["How it works","#how"],["Features","#features"],["Pricing","#pricing"],["FAQ","#faq"]].map(([l,h])=><a onClick={()=>setMenu(false)} key={h} href={h} className="rounded-lg px-3 py-3 text-sm hover:bg-soft">{l}</a>)}</nav>}
    </header>

    <main id="top">
      <section className="relative overflow-hidden pb-20 pt-16 sm:pt-24">
        <div className="grid-bg absolute inset-0" />
        <div className="shell relative grid items-center gap-14 lg:grid-cols-[1fr_.9fr]">
          <div>
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-line bg-card px-3 py-1.5 text-xs text-muted"><Sparkles className="size-3.5 text-brand"/>Meet your new operations teammate</div>
            <h1 className="max-w-2xl text-balance text-5xl font-medium leading-[1.02] tracking-[-.06em] sm:text-7xl">Less busywork.<br/><span className="text-brand">More forward motion.</span></h1>
            <p className="mt-6 max-w-xl text-pretty text-lg leading-8 text-muted">Agentflow turns loose requests into finished routines—from the morning brief to the follow-up everyone forgot.</p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row"><a href="#pricing" className="btn btn-primary">Start for free <ArrowRight className="size-4"/></a><a href="#how" className="btn btn-secondary"><CirclePlay className="size-4 text-brand"/>Watch the workflow</a></div>
            <p className="mt-4 text-xs text-muted">Free for two automations · No credit card</p>
          </div>
          <div className="relative mx-auto w-full max-w-md">
            <div className="absolute -inset-10 rounded-full bg-brand/15 blur-3xl"/>
            <div className="card float-slow relative overflow-hidden shadow-[0_30px_80px_-40px_var(--brand)]">
              <div className="flex items-center justify-between border-b border-line px-5 py-4"><div className="flex items-center gap-2 text-sm font-medium"><span className="grid size-7 place-items-center rounded-lg bg-soft text-brand"><Bot className="size-4"/></span>Agentflow</div><MoreHorizontal className="size-4 text-muted"/></div>
              <div className="space-y-4 p-5">
                <div className="ml-10 rounded-2xl rounded-br-md bg-soft p-3.5 text-xs leading-5 text-muted">Pull together yesterday’s product updates and share a brief with the team at 9.</div>
                <div className="flex gap-3"><span className="grid size-7 shrink-0 place-items-center rounded-lg bg-brand text-on-brand"><Sparkles className="size-3.5"/></span><div className="text-xs leading-5 text-muted">I found updates in Linear, GitHub and Slack. Here’s the draft I’ll send.</div></div>
                <div className="rounded-xl border border-line bg-paper p-4"><div className="flex items-center justify-between"><span className="text-xs font-medium">Product daily brief</span><span className="rounded-full bg-good/10 px-2 py-1 text-[9px] text-good">READY</span></div><div className="mt-3 space-y-2 text-[10px] text-muted">{["Checkout redesign reached review", "API latency down 18% this week", "Two launch blockers need owners"].map(x=><div key={x} className="flex gap-2"><CheckCircle2 className="size-3.5 shrink-0 text-good"/>{x}</div>)}</div></div>
                <div className="flex items-center gap-2 rounded-xl border border-line px-3 py-2.5 text-[10px] text-muted"><span className="flex-1">Ask a follow-up…</span><Send className="size-3.5 text-brand"/></div>
              </div>
            </div>
            <div className="card absolute -bottom-6 -left-4 flex items-center gap-3 p-3 shadow-lg sm:-left-10"><span className="grid size-9 place-items-center rounded-xl bg-good/10 text-good"><Check className="size-4"/></span><div><p className="text-xs font-medium">Shared to #product</p><p className="mt-0.5 text-[10px] text-muted">Just now · 12 people</p></div></div>
          </div>
        </div>
      </section>

      <section className="border-y border-line bg-card/50 py-7"><div className="shell flex flex-wrap items-center justify-center gap-x-10 gap-y-5 text-sm font-semibold text-muted sm:justify-between"><span className="w-full text-center font-mono text-[10px] font-normal tracking-wider sm:w-auto">IN GOOD COMPANY</span>{["KIN & CO","MONTAGUE","SUPERLIST","FIELDWORK","DAYBREAK"].map(x=><span key={x}>{x}</span>)}</div></section>

      <section id="features" className="shell py-24 sm:py-32">
        <div className="max-w-2xl"><p className="eyebrow">Useful from day one</p><h2 className="mt-4 text-4xl font-medium tracking-[-.05em] sm:text-5xl">Give it the work you’d rather not repeat.</h2><p className="mt-5 text-lg leading-8 text-muted">Agentflow keeps context, follows your playbook and shows its work.</p></div>
        <div className="mt-12 grid gap-5 md:grid-cols-3">{features.map(({icon:Icon,title,text,tag},i)=><article key={title} className="card flex flex-col p-6 sm:p-7"><div className="mb-8 flex h-36 items-center justify-center rounded-2xl bg-soft/70"><div className="relative grid size-16 place-items-center rounded-2xl bg-card text-brand shadow-sm"><Icon className="size-7"/><span className="absolute -right-2 -top-2 grid size-6 place-items-center rounded-full bg-brand font-mono text-[10px] text-on-brand">0{i+1}</span></div></div><span className="font-mono text-[9px] tracking-wider text-brand uppercase">{tag}</span><h3 className="mt-3 text-xl font-medium tracking-tight">{title}</h3><p className="mt-3 text-sm leading-6 text-muted">{text}</p></article>)}</div>
      </section>

      <section id="how" className="border-y border-line bg-card/55 py-24 sm:py-28"><div className="shell"><div className="text-center"><p className="eyebrow">A simple operating rhythm</p><h2 className="mt-4 text-4xl font-medium tracking-[-.05em] sm:text-5xl">From request to routine in four steps.</h2></div><div className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">{[
        [MessageSquare,"Tell it the outcome","Describe the result, not the exact steps. Add an example if you have one."],
        [Workflow,"Shape the playbook","Agentflow proposes a workflow with the right tools, owners and approvals."],
        [CirclePlay,"Put it to work","Run it once or set a schedule. Follow each action from the activity view."],
        [WandSparkles,"Improve as you go","Edit the instructions anytime. Agentflow keeps your changes for the next run."],
      ].map(([Icon,title,text],i)=><div key={title} className="relative"><span className="font-mono text-xs text-brand">0{i+1}</span><div className="mt-5 grid size-11 place-items-center rounded-xl border border-line bg-card text-brand"><Icon className="size-5"/></div><h3 className="mt-5 font-medium">{title}</h3><p className="mt-2 text-sm leading-6 text-muted">{text}</p></div>)}</div></div></section>

      <section className="shell py-20"><figure className="card mx-auto max-w-4xl p-8 text-center sm:p-12"><div className="mx-auto grid size-11 place-items-center rounded-full bg-soft font-mono text-xs text-brand">JM</div><blockquote className="mt-6 text-balance text-2xl font-medium leading-9 tracking-tight sm:text-3xl">“Our weekly brief used to take someone half a day. Now it’s waiting when we arrive—and it’s better than the manual version.”</blockquote><figcaption className="mt-6 text-sm"><strong>Jules Morgan</strong><span className="mt-1 block text-xs text-muted">COO at Fieldwork</span></figcaption></figure></section>

      <section id="pricing" className="border-y border-line bg-card/50 py-24"><div className="shell"><div className="text-center"><p className="eyebrow">Start small, grow when ready</p><h2 className="mt-4 text-4xl font-medium tracking-[-.05em] sm:text-5xl">Pricing without the puzzle.</h2><div className="mt-7 inline-flex rounded-xl border border-line bg-card p-1"><button type="button" onClick={()=>setYearly(false)} aria-pressed={!yearly} className={`rounded-lg px-4 py-2 text-xs ${!yearly?"bg-ink text-paper":"text-muted"}`}>Monthly</button><button type="button" onClick={()=>setYearly(true)} aria-pressed={yearly} className={`rounded-lg px-4 py-2 text-xs ${yearly?"bg-ink text-paper":"text-muted"}`}>Yearly · save 20%</button></div></div><div className="mt-12 grid gap-5 md:grid-cols-3">{plans.map(p=><article key={p.name} className={`card relative flex flex-col p-7 ${p.popular?"border-brand shadow-[0_24px_70px_-45px_var(--brand)]":""}`}>{p.popular&&<span className="absolute right-5 top-0 -translate-y-1/2 rounded-full bg-brand px-3 py-1 font-mono text-[9px] text-on-brand">MOST USEFUL</span>}<h3 className="text-lg font-medium">{p.name}</h3><p className="mt-2 text-sm text-muted">{p.text}</p><div className="mt-6 flex items-end gap-2"><span className="text-5xl tracking-[-.06em]">${p.monthly===0?0:yearly?Math.round(p.monthly*.8):p.monthly}</span><span className="pb-1 text-xs text-muted">/ person / month</span></div><a href="#cta" className={`btn mt-7 w-full ${p.popular?"btn-primary":"btn-secondary"}`}>{p.monthly===0?"Create free workspace":"Start 14-day trial"}</a><ul className="mt-7 space-y-3">{p.features.map(f=><li key={f} className="flex gap-2 text-sm text-muted"><Check className="mt-0.5 size-4 shrink-0 text-good"/>{f}</li>)}</ul></article>)}</div></div></section>

      <section id="faq" className="shell grid gap-10 py-24 lg:grid-cols-[.7fr_1.3fr]"><div><p className="eyebrow">Good to know</p><h2 className="mt-4 text-4xl font-medium tracking-[-.05em]">A few common questions.</h2></div><div>{faqs.map(([q,a])=><details key={q} className="border-b border-line first:border-t"><summary className="flex items-center justify-between gap-4 py-5 text-sm font-medium">{q}<Plus className="plus size-4 text-muted"/></summary><p className="pb-5 pr-8 text-sm leading-6 text-muted">{a}</p></details>)}</div></section>

      <section id="cta" className="shell pb-20"><div className="relative overflow-hidden rounded-3xl bg-brand px-6 py-16 text-center text-on-brand sm:py-20"><div className="absolute inset-0 grid-bg opacity-20"/><div className="relative"><Sparkles className="mx-auto size-7"/><h2 className="mx-auto mt-5 max-w-xl text-balance text-4xl font-medium tracking-[-.05em] sm:text-5xl">Let the routine work take care of itself.</h2><p className="mx-auto mt-5 max-w-md text-sm leading-6 opacity-80">Build your first useful automation today. Keep it free for as long as you like.</p><a href="mailto:hello@agentflow.app" className="btn mt-8 bg-card text-ink">Try Agentflow free <ArrowRight className="size-4"/></a></div></div></section>
    </main>
    <footer className="border-t border-line"><div className="shell flex flex-col gap-6 py-9 text-xs text-muted sm:flex-row sm:items-center sm:justify-between"><a href="#top" className="flex items-center gap-2 font-semibold text-ink"><Workflow className="size-4 text-brand"/>Agentflow</a><div className="flex gap-5"><a href="#features">Features</a><a href="#pricing">Pricing</a><a href="mailto:hello@agentflow.app">Contact</a></div><p>© 2026 Agentflow. Less busywork, more progress.</p></div></footer>
  </>;
}
