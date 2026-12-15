import { Plus } from "lucide-react";
import { faqs } from "../content";
import Reveal from "./reveal";
import { SectionHeading } from "./ui";

export default function Faq() {
  return (
    <section id="faq" className="border-t border-line bg-panel/40">
      <div className="mx-auto grid max-w-6xl scroll-mt-24 gap-12 px-5 py-24 sm:px-8 sm:py-32 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20">
        <Reveal><SectionHeading align="left" eyebrow="The useful details" title={<>Questions, <span className="text-accent">answered.</span></>} description="Everything you need to know before connecting your first repository. Need something else? Email hello@devcanvas.app." /></Reveal>
        <Reveal delay={1}><div className="border-t border-line">{faqs.map((item, index) => <details key={item.question} className="group border-b border-line" open={index === 0}><summary className="flex cursor-pointer items-center justify-between gap-5 py-6 text-left text-base font-medium tracking-[-0.02em] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"><span>{item.question}</span><Plus className="faq-icon size-4 shrink-0 text-muted group-open:text-accent" aria-hidden="true" /></summary><p className="max-w-xl pb-6 pr-8 text-sm leading-6 text-muted">{item.answer}</p></details>)}</div></Reveal>
      </div>
    </section>
  );
}
