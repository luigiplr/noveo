import { Quote } from "lucide-react";
import { testimonials } from "../content";
import Reveal from "./reveal";
import { SectionHeading } from "./ui";

export default function Testimonials() {
  return (
    <section id="customers" className="scroll-mt-24 overflow-hidden border-y border-line bg-panel/45 py-24 sm:py-32">
      <div className="mx-auto max-w-6xl px-5 sm:px-8"><Reveal><SectionHeading eyebrow="From teams who ship" title={<>Good work moves <span className="text-accent">faster together.</span></>} description="Engineers, designers and product teams use DevCanvas to spend less time on routine work and more time improving the product." /></Reveal></div>
      <Reveal className="marquee-fade mt-16 space-y-4" delay={1}>
        <TestimonialRow items={testimonials.slice(0, 6)} />
        <TestimonialRow items={testimonials.slice(6)} reverse />
      </Reveal>
    </section>
  );
}

function TestimonialRow({ items, reverse = false }) {
  return (
    <div className={`marquee ${reverse ? "marquee-reverse" : ""}`}>
      {[0, 1].map((copy) => <div key={copy} className="marquee-group" aria-hidden={copy === 1 ? "true" : undefined}>{items.map((item) => <article key={`${copy}-${item.name}`} className="flex w-[320px] shrink-0 flex-col rounded-2xl border border-line bg-panel p-6 shadow-sm sm:w-[390px]"><Quote className="size-5 fill-accent/10 text-accent" aria-hidden="true" /><blockquote className="mt-5 flex-1 text-pretty text-sm leading-6 text-ink/85">“{item.quote}”</blockquote><div className="mt-6 flex items-center gap-3 border-t border-line pt-5"><span className="grid size-10 place-items-center rounded-full bg-editor font-mono text-[11px] font-medium text-accent">{item.initials}</span><div><p className="text-xs font-medium">{item.name}</p><p className="mt-1 text-[10px] text-muted">{item.role}</p></div></div></article>)}</div>)}
    </div>
  );
}
