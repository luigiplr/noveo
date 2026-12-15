import { ArrowDown, ArrowRight, Play, Sparkles } from "lucide-react";
import { companyLogos } from "../content";
import ProductDemo from "./product-demo";
import Reveal from "./reveal";
import { ButtonLink } from "./ui";

export default function Hero() {
  return (
    <section id="top" className="relative overflow-hidden pb-20 pt-32 sm:pb-28 sm:pt-40">
      <div className="hero-grid pointer-events-none absolute inset-x-0 top-0 h-[780px] opacity-70" aria-hidden="true" />
      <div className="hero-glow pointer-events-none absolute left-1/2 top-[260px] h-[420px] w-[900px] -translate-x-1/2" aria-hidden="true" />
      <div className="relative mx-auto max-w-6xl px-5 sm:px-8">
        <Reveal className="mx-auto flex max-w-4xl flex-col items-center text-center">
          <a href="#features" className="group mb-7 inline-flex items-center gap-2 rounded-full border border-line bg-panel/80 py-1.5 pl-2 pr-3 text-xs text-muted shadow-sm backdrop-blur transition hover:border-accent/40 hover:text-ink"><span className="inline-flex items-center gap-1 rounded-full bg-accent/10 px-2.5 py-1 font-medium text-accent"><Sparkles className="size-3" /> New</span> Meet parallel workspace agents <ArrowRight className="size-3.5 transition group-hover:translate-x-0.5" /></a>
          <h1 className="text-balance text-5xl font-medium leading-[0.99] tracking-[-0.065em] sm:text-7xl lg:text-[82px]">Turn good ideas into <span className="text-accent">working software.</span></h1>
          <p className="mt-7 max-w-2xl text-pretty text-base leading-7 text-muted sm:text-lg">DevCanvas gives your team AI agents that understand the repo, plan the work and open reviewable changes—without taking you out of the flow.</p>
          <div className="mt-8 flex w-full flex-col items-center justify-center gap-3 sm:w-auto sm:flex-row">
            <ButtonLink href="#pricing" variant="accent" arrow className="w-full !px-6 sm:w-auto">Start building free</ButtonLink>
            <ButtonLink href="#workflow" variant="secondary" className="w-full !px-6 sm:w-auto"><Play className="size-3.5 fill-current" /> See how it works</ButtonLink>
          </div>
          <p className="mt-4 font-mono text-[10px] tracking-wide text-muted">No credit card · Your first project is free</p>
        </Reveal>

        <Reveal className="relative mt-16 sm:mt-20" delay={1}>
          <div className="absolute -inset-8 -z-10 rounded-full bg-accent/10 blur-3xl" aria-hidden="true" />
          <ProductDemo />
          <div className="absolute -bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full border border-line bg-panel px-4 py-2 text-[10px] text-muted shadow-lg"><span className="size-1.5 rounded-full bg-success" /> Built for review, not just generation</div>
        </Reveal>

        <Reveal className="mt-24" delay={2}>
          <p className="text-center font-mono text-[10px] tracking-[0.16em] text-muted uppercase">Trusted by teams building what’s next</p>
          <div className="mt-8 grid grid-cols-2 items-center gap-x-5 gap-y-7 text-center sm:grid-cols-5">
            {companyLogos.map((logo, index) => <span key={logo} className={`text-lg font-semibold tracking-[-0.045em] text-muted ${index === companyLogos.length - 1 ? "col-span-2 sm:col-span-1" : ""}`}>{logo}</span>)}
          </div>
        </Reveal>
        <a href="#features" className="mx-auto mt-16 hidden size-10 place-items-center rounded-full border border-line text-muted transition hover:border-accent hover:text-accent sm:grid" aria-label="Explore features"><ArrowDown className="size-4" /></a>
      </div>
    </section>
  );
}
