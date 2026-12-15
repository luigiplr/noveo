import { ArrowUp, GitBranch, MessageCircle, Users } from "lucide-react";
import { footerGroups, site } from "../content";
import Reveal from "./reveal";
import { Brand, ButtonLink } from "./ui";

export function FinalCta() {
  return (
    <section id="cta" className="relative overflow-hidden border-t border-line">
      <div className="hero-grid pointer-events-none absolute inset-0 opacity-60" aria-hidden="true" />
      <div className="hero-glow pointer-events-none absolute bottom-[-180px] left-1/2 h-[500px] w-[900px] -translate-x-1/2" aria-hidden="true" />
      <div className="relative mx-auto max-w-6xl scroll-mt-24 px-5 py-28 text-center sm:px-8 sm:py-36">
        <Reveal className="mx-auto flex max-w-3xl flex-col items-center">
          <div className="mb-7 grid size-12 place-items-center rounded-2xl border border-line bg-panel shadow-sm"><Brand compact /></div>
          <h2 className="text-balance text-4xl font-medium leading-[1.04] tracking-[-0.055em] sm:text-6xl">Your next release <span className="text-accent">starts here.</span></h2>
          <p className="mt-6 max-w-xl text-pretty text-base leading-7 text-muted sm:text-lg">Bring the repo. Keep the standards. Let DevCanvas take care of the repetitive work between a good idea and a solid pull request.</p>
          <ButtonLink href="mailto:hello@devcanvas.app?subject=Starting%20with%20DevCanvas" variant="accent" arrow className="mt-8 !px-6">Start your first project</ButtonLink>
          <p className="mt-4 font-mono text-[10px] text-muted">Free plan included · Set up in minutes</p>
        </Reveal>
      </div>
    </section>
  );
}

export function Footer() {
  return (
    <footer className="border-t border-line bg-panel/55">
      <div className="mx-auto max-w-6xl px-5 py-14 sm:px-8 sm:py-16">
        <div className="grid gap-12 sm:grid-cols-2 lg:grid-cols-[1.5fr_repeat(3,1fr)]">
          <div><a href="#top" className="inline-flex rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"><Brand /></a><p className="mt-5 max-w-xs text-sm leading-6 text-muted">A thoughtful AI workspace for teams who care about how software gets made.</p><a href={`mailto:${site.email}`} className="mt-5 inline-block text-xs text-muted transition hover:text-accent">{site.email}</a></div>
          {footerGroups.map((group) => <div key={group.title}><h3 className="font-mono text-[10px] font-medium tracking-[0.14em] text-ink uppercase">{group.title}</h3><ul className="mt-5 space-y-3.5">{group.links.map((link) => <li key={link.label}><a href={link.href} className="text-sm text-muted transition hover:text-ink">{link.label}</a></li>)}</ul></div>)}
        </div>
        <div className="mt-14 flex flex-col gap-5 border-t border-line pt-7 text-xs text-muted sm:flex-row sm:items-center sm:justify-between"><p>© 2026 DevCanvas. Built for better building.</p><div className="flex items-center gap-2"><a href="mailto:hello@devcanvas.app" className="grid size-9 place-items-center rounded-full border border-line transition hover:border-accent hover:text-accent" aria-label="Contact DevCanvas"><MessageCircle className="size-4" /></a><a href="#customers" className="grid size-9 place-items-center rounded-full border border-line transition hover:border-accent hover:text-accent" aria-label="DevCanvas community"><Users className="size-4" /></a><a href="#workflow" className="grid size-9 place-items-center rounded-full border border-line transition hover:border-accent hover:text-accent" aria-label="DevCanvas development workflow"><GitBranch className="size-4" /></a><a href="#top" className="ml-2 grid size-9 place-items-center rounded-full border border-line transition hover:border-accent hover:text-accent" aria-label="Back to top"><ArrowUp className="size-4" /></a></div></div>
      </div>
    </footer>
  );
}
