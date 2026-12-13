// The frame of the Terms and Privacy pages (app/terms, app/privacy): plain, readable type on the
// site's own tokens, light and dark, with nothing moving behind the text. Server-rendered; no
// Linux, no Service Worker (app/layout.tsx starts those on / only).
import type { ReactNode } from "react";
import { TERMS_DATE } from "@/legal";

export function LegalShell({ title, children, other }: { title: string; children: ReactNode; other: { href: string; label: string } }) {
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="mx-auto flex h-14 max-w-[720px] items-center justify-between px-6">
        <a href="/" className="flex items-center gap-2 rounded-md text-[13.5px] font-medium tracking-tight outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          <svg viewBox="0 0 64 64" className="size-5" aria-hidden>
            <path d="M14 52V30a14 14 0 0 1 28 0v22" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
            <circle cx="52" cy="16" r="5" className="fill-agent" />
          </svg>
          Noveo
        </a>
        <a href={other.href} className="text-[13px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">{other.label}</a>
      </header>
      <main className="mx-auto max-w-[720px] px-6 pt-10 pb-24">
        <p className="font-mono text-[11.5px] tracking-wide text-muted-foreground">Updated {TERMS_DATE}</p>
        <h1 className="mt-3 text-[32px] leading-[1.1] font-semibold tracking-[-0.02em] text-balance sm:text-[38px]">{title}</h1>
        <div className="legal mt-8">{children}</div>
      </main>
    </div>
  );
}

/** A numbered section. */
export function Section({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="border-t py-7 first:border-t-0 first:pt-0">
      <h2 className="flex items-baseline gap-3 text-[17px] font-semibold tracking-tight">
        <span className="font-mono text-[12px] font-normal text-muted-foreground tabular-nums">{String(n).padStart(2, "0")}</span>
        {title}
      </h2>
      <div className="mt-3 space-y-3 pl-8 text-[15px] leading-relaxed text-pretty text-muted-foreground [&_a]:text-foreground [&_a]:underline [&_a]:decoration-border [&_a]:underline-offset-2 [&_strong]:font-medium [&_strong]:text-foreground [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5">
        {children}
      </div>
    </section>
  );
}
