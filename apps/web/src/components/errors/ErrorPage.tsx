// The frame of the error pages (app/not-found.tsx, app/error.tsx, app/global-error.tsx): the
// header of the Terms and Privacy pages (LegalShell.tsx), its logo in points, then the code in points above a short
// heading, one line of copy and the way out, then (404) a few places worth going instead. The picture sits in its own box above the text,
// so nothing moves behind the words. Renders on the server too; only ErrorScene is a client part.
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ErrorScene } from "./ErrorScene";

export function ErrorPage({ code, mood, title, children, actions, more }: {
  code: string;
  mood: "calm" | "broken";
  title: string;
  children: ReactNode;
  actions: ReactNode;
  more?: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="mx-auto flex h-14 w-full max-w-[1120px] items-center justify-between px-6">
        <a href="/" className="flex items-center gap-2 rounded-md text-ui font-medium tracking-tight outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          {/* The slot the scene's points mark gathers into (ErrorScene.tsx); the drawn mark shows until then, and without WebGL. */}
          <span data-error-logo className="group/logo relative block size-6">
            <svg viewBox="11 10 47 45" className="size-full transition-opacity duration-700 group-data-[live]/logo:opacity-0" aria-hidden>
              <path d="M14 52V30a14 14 0 0 1 28 0v22" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
              <circle cx="52" cy="16" r="5" className="fill-agent" />
            </svg>
          </span>
          Noveo
        </a>
        <Button variant="ghost" size="sm" asChild><a href="/app">Open Noveo</a></Button>
      </header>
      <main className="mx-auto flex w-full max-w-[720px] flex-1 flex-col items-center justify-center px-6 pb-24 text-center">
        <ErrorScene code={code} mood={mood} />
        <h1 className="mt-6 text-[28px] leading-[1.15] font-semibold tracking-[-0.02em] text-balance sm:text-[32px]"><span className="sr-only">Error {code}: </span>{title}</h1>
        <p className="mt-3 max-w-[420px] text-title leading-relaxed text-pretty text-muted-foreground">{children}</p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-2">{actions}</div>
        {more ? <div className="mt-14 w-full">{more}</div> : null}
      </main>
    </div>
  );
}
