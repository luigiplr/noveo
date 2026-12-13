// The frame of the error pages (app/not-found.tsx, app/error.tsx, app/global-error.tsx): the
// header of the Terms and Privacy pages (LegalShell.tsx), then the code in points above a short
// heading, one line of copy and the way out. The picture sits in its own box above the text,
// so nothing moves behind the words. Renders on the server too; only ErrorScene is a client part.
import type { ReactNode } from "react";
import { ErrorScene } from "./ErrorScene";

export function ErrorPage({ code, mood, title, children, actions }: {
  code: string;
  mood: "calm" | "broken";
  title: string;
  children: ReactNode;
  actions: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="mx-auto flex h-14 w-full max-w-[720px] items-center px-6">
        <a href="/" className="flex items-center gap-2 rounded-md text-[13.5px] font-medium tracking-tight outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          <svg viewBox="0 0 64 64" className="size-5" aria-hidden>
            <path d="M14 52V30a14 14 0 0 1 28 0v22" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
            <circle cx="52" cy="16" r="5" className="fill-agent" />
          </svg>
          Noveo
        </a>
      </header>
      <main className="mx-auto flex w-full max-w-[720px] flex-1 flex-col items-center justify-center px-6 pb-24 text-center">
        <ErrorScene code={code} mood={mood} />
        <p className="mt-6 font-mono text-[11.5px] tracking-wide text-muted-foreground tabular-nums">Error {code}</p>
        <h1 className="mt-2 text-[28px] leading-[1.15] font-semibold tracking-[-0.02em] text-balance sm:text-[32px]">{title}</h1>
        <p className="mt-3 max-w-[420px] text-[15px] leading-relaxed text-pretty text-muted-foreground">{children}</p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-2">{actions}</div>
      </main>
    </div>
  );
}
