"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { plans } from "../content";
import Reveal from "./reveal";
import { ButtonLink, SectionHeading } from "./ui";

export default function Pricing() {
  const [annual, setAnnual] = useState(true);

  return (
    <section id="pricing" className="mx-auto max-w-6xl scroll-mt-24 px-5 py-24 sm:px-8 sm:py-32">
      <Reveal><SectionHeading eyebrow="Simple, flexible pricing" title={<>Start small. <span className="text-accent">Scale when it helps.</span></>} description="Explore the full workflow on your own, then add your team when you are ready. Every paid plan starts with a 14-day trial." /></Reveal>
      <Reveal className="mt-9 flex justify-center" delay={1}>
        <div className="inline-flex rounded-full border border-line bg-panel p-1" aria-label="Billing period">
          <button type="button" onClick={() => setAnnual(false)} aria-pressed={!annual} className={`rounded-full px-4 py-2 text-xs font-medium transition ${!annual ? "bg-ink text-canvas shadow-sm" : "text-muted hover:text-ink"}`}>Monthly</button>
          <button type="button" onClick={() => setAnnual(true)} aria-pressed={annual} className={`flex items-center gap-2 rounded-full px-4 py-2 text-xs font-medium transition ${annual ? "bg-ink text-canvas shadow-sm" : "text-muted hover:text-ink"}`}>Yearly <span className={`rounded-full px-1.5 py-0.5 text-[9px] ${annual ? "bg-accent text-on-accent" : "bg-accent/10 text-accent"}`}>Save 25%</span></button>
        </div>
      </Reveal>
      <div className="mt-12 grid items-stretch gap-5 lg:grid-cols-3">
        {plans.map((plan, index) => {
          const price = annual ? plan.annual : plan.monthly;
          return (
            <Reveal key={plan.name} delay={index + 1} className="h-full">
              <article className={`relative flex h-full flex-col rounded-2xl border bg-panel p-7 sm:p-8 ${plan.popular ? "border-accent shadow-[0_24px_80px_-50px_var(--accent)]" : "border-line"}`}>
                {plan.popular && <span className="absolute right-6 top-0 -translate-y-1/2 rounded-full bg-accent px-3 py-1 font-mono text-[9px] font-medium tracking-wider text-on-accent uppercase">Most popular</span>}
                <div><h3 className="text-xl font-medium tracking-tight">{plan.name}</h3><p className="mt-2 min-h-10 text-sm leading-5 text-muted">{plan.description}</p></div>
                <div className="mt-7 flex items-end gap-2"><span className="text-5xl font-medium tracking-[-0.06em]">${price}</span><span className="pb-1.5 text-xs text-muted">{plan.suffix}</span></div>
                {price > 0 && <p className="mt-2 h-4 text-[10px] text-muted">{annual ? "Billed annually" : "Billed monthly"}</p>}
                <ButtonLink href="#cta" variant={plan.popular ? "accent" : "secondary"} className="mt-7 w-full">{plan.cta}</ButtonLink>
                <div className="my-7 h-px bg-line" />
                <p className="mb-4 font-mono text-[10px] tracking-wider text-muted uppercase">What’s included</p>
                <ul className="space-y-3.5">{plan.features.map((feature) => <li key={feature} className="flex items-start gap-2.5 text-sm text-muted"><span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-success/10 text-success"><Check className="size-2.5" /></span>{feature}</li>)}</ul>
              </article>
            </Reveal>
          );
        })}
      </div>
      <p className="mt-8 text-center text-xs text-muted">Prices in USD. Change plans or cancel any time.</p>
    </section>
  );
}
