"use client";
// The landing's workspace, played as the app plays it (src/components/factory): the left pane's
// fx terminal or Chat (one conversation, as in the app), and the right pane's Preview, Terminal
// and Editor tabs. A prompt is typed and sent, the agent writes the page in the Editor, sets up
// its database, and the Preview shows the site. The fx view follows fx's own terminal (fx.sh):
// a plain grid in Geist Mono, a heavy bar at the prompt, a status line under it.
// The panes' header and tabs are the app's own (PaneHeader.tsx), and the Editor is laid out like
// FilesPane, in the app's theme tokens under .dark, so it looks like the app it stands for.
// One clock drives it all; it runs only while on screen, has a pause button, and reduced motion
// gets the finished state.
import { useEffect, useRef, useState } from "react";
import { ChevronRight, CodeXml, Eye, File, FileCode2, FileJson, FilePlus2, FolderOpen, MessageSquare, SquareTerminal } from "lucide-react";
import { HeaderTabs, PaneHeader } from "@/components/factory/PaneHeader";
import { cn } from "@/ui/utils";

const PROMPT = "A booking site for my pottery studio, with classes and spots left";
const REPLY = "Wheel and kiln is up. Classes and spots come from a Postgres database in your browser.";
type Tok = [string, string];
const CODE: Tok[][] = [
  [["k", "import "], ["p", "{ "], ["x", "db, classes"], ["p", " } "], ["k", "from "], ["s", '"@/db"'], ["p", ";"]],
  [["k", "import "], ["p", "{ "], ["x", "Nav, Hero, Week"], ["p", " } "], ["k", "from "], ["s", '"@/components"'], ["p", ";"]],
  [["p", ""]],
  [["k", "export default async function "], ["f", "Page"], ["p", "() {"]],
  [["k", "  const "], ["x", "week"], ["p", " = "], ["k", "await "], ["x", "db.select().from(classes)"], ["p", ";"]],
  [["k", "  return"], ["p", " ("]],
  [["p", "    <"], ["t", "main"], ["a", " className"], ["p", "="], ["s", '"bg-stone-50"'], ["p", ">"]],
  [["p", "      <"], ["f", "Nav"], ["p", " />"]],
  [["p", "      <"], ["f", "Hero"], ["a", " title"], ["p", "="], ["s", '"Make something with your hands"'], ["p", " />"]],
  [["p", "      <"], ["f", "Week"], ["a", " classes"], ["p", "={"], ["x", "week"], ["p", "} />"]],
  [["p", "    </"], ["t", "main"], ["p", ">"]],
  [["p", "  );"]],
  [["p", "}"]],
];
const CHARS = CODE.map((l) => l.reduce((n, [, s]) => n + s.length, 0));
const TOTAL = CHARS.reduce((a, b) => a + b, 0);
/** Where each line starts in the typed-out text. */
const STARTS = CHARS.map((_, i) => CHARS.slice(0, i).reduce((a, b) => a + b, 0));
/** What the agent does, in order: [verb, target, extra, starts at]. */
const STEPS: Array<[string, string, string, number]> = [
  ["edit", "app/page.tsx", "+13", 2.4], ["edit", "components/week.tsx", "+64", 6.0],
  ["bash", "drizzle-kit migrate", "", 7.0], ["bash", "next dev --turbopack", "", 7.6],
];
// The timeline, in seconds.
const T = { type: 2.2, send: 2.4, code: 6.0, preview: 8.2, reply: 9.8, loop: 17 };
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const CLASSES: Array<[string, string, string, number, number]> = [
  ["Tue 7 pm", "Throwing on the wheel", "MA", 3, 8], ["Thu 7 pm", "Glazing and firing", "JR", 6, 8], ["Sat 10 am", "Hand building", "MA", 1, 10],
];

function Line({ toks, upTo }: { toks: Tok[]; upTo: number }) {
  const parts: React.ReactNode[] = [];
  for (let i = 0, left = upTo; i < toks.length && left > 0; left -= toks[i][1].length, i++) {
    const [c, s] = toks[i];
    parts.push(<span key={i} className={`c-${c}`}>{s.slice(0, left)}</span>);
  }
  return <>{parts}</>;
}

/** The project's files, as the Editor's tree shows them. */
const TREE: Array<[number, string, "dir" | "tsx" | "ts" | "json"]> = [
  [0, "app", "dir"], [1, "layout.tsx", "tsx"], [1, "page.tsx", "tsx"], [0, "components", "dir"], [1, "hero.tsx", "tsx"], [1, "nav.tsx", "tsx"], [1, "week.tsx", "tsx"],
  [0, "db", "dir"], [1, "schema.ts", "ts"], [0, "package.json", "json"],
];
const LOG = ["$ drizzle-kit migrate", "  applied 0001_classes.sql", "$ next dev --turbopack", "  ▲ Next.js 16", "  ✓ Ready on http://localhost:3000", "  GET / 200 in 84ms"];

/** The site the agent builds: a nav, a hero with pots, and this week's classes with spots left. */
function Site({ shown }: { shown: (k: number) => boolean }) {
  return (
    <div className="ws-site">
      {shown(0) && (
        <div className="ws-nav">
          <b>Wheel and kiln</b><span>Classes</span><span>Studio</span><span>Gift cards</span><i>Book</i>
        </div>
      )}
      {shown(1) && (
        <div className="ws-hero">
          <div>
            <h4>Make something with your hands</h4>
            <p>Evening and weekend classes by the canal.</p>
            <span className="ws-cta">See this week</span>
          </div>
          <svg viewBox="0 0 200 140" aria-hidden="true">
            <rect width="200" height="140" rx="10" fill="#e9d7c0" />
            <circle cx="150" cy="38" r="20" fill="#f3e4cf" />
            <rect y="104" width="200" height="36" fill="#d9c0a2" />
            <path d="M40 104c-14-10-16-30-8-44 4-7 4-12 0-16h28c-4 4-4 9 0 16 8 14 6 34-8 44z" fill="#b5532f" />
            <path d="M86 104c-8-6-10-18-5-28 3-5 3-9 0-12h22c-3 3-3 7 0 12 5 10 3 22-5 28z" fill="#5f6b45" />
            <path d="M122 104c-18-4-22-24-14-34h44c8 10 4 30-14 34z" fill="#d98b5f" />
            <rect x="108" y="66" width="44" height="5" rx="2.5" fill="#c06e44" />
          </svg>
        </div>
      )}
      {shown(2) && (
        <div className="ws-week">
          {CLASSES.map(([when, name, who, left, of]) => (
            <div key={name} className="ws-class">
              <span className="mono">{when}</span>
              <b>{name}</b>
              <div className="ws-left"><i style={{ width: `${(1 - left / of) * 100}%` }} /></div>
              <div className="ws-meta"><em>{who}</em><span>{left === 1 ? "1 spot left" : `${left} of ${of} left`}</span></div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function WorkspaceDemo() {
  const [t, setT] = useState(T.reply + 1);
  const [paused, setPaused] = useState(false);
  const [left, setLeft] = useState<"terminal" | "chat">("terminal");
  // A tab the visitor picked; the timeline drives the tabs until then.
  const [pick, setPick] = useState<"preview" | "linux" | "files" | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || paused) return;
    let raf = 0, seen = false, last = 0, clock = t > T.reply ? 0 : t;
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; });
    if (box.current) io.observe(box.current);
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0; last = now;
      if (!seen || document.hidden) return;
      clock = (clock + dt) % T.loop;
      setT(clock);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); io.disconnect(); };
    // The clock picks up where it was only when paused or played.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused]);

  const typed = PROMPT.slice(0, Math.round(clamp(t / T.type) * PROMPT.length));
  const sent = t >= T.send;
  const chars = Math.round(clamp((t - STEPS[0][3]) / (T.code - STEPS[0][3])) * TOTAL);
  const shown = (k: number) => t >= T.preview + k * 0.3;
  const steps = STEPS.filter((s) => t >= s[3]);
  const done = (i: number) => t >= (STEPS[i + 1]?.[3] ?? T.preview);

  const tab = pick ?? (t >= T.preview || t < STEPS[0][3] ? "preview" : "files");
  return (
    <div className="dark wd" ref={box}>
      <div className="wd-left flex min-w-0 flex-col border-r">
        <PaneHeader>
          <HeaderTabs value={left} onChange={setLeft} options={[["terminal", "fx", null], ["chat", "Chat", MessageSquare]]} />
        </PaneHeader>
        {left === "terminal" ? (
          <pre className="wd-fx">
            <span className="hi">𝒇x</span> · Run /help for commands{"\n\n"}
            {sent && <><span className="bar">┃</span> <span className="hi">{PROMPT}</span>{"\n\n"}</>}
            {steps.map(([verb, target, extra], i) => (
              <span key={target}>{done(i) ? "✓" : "·"} {verb} <span className="hi">{target}</span>{extra && <span className="add"> {extra}</span>}{"\n"}</span>
            ))}
            {t >= T.reply && <>{"\n"}<span className="hi">{REPLY}</span>{"\n"}</>}
            {"\n"}<span className="bar">┃</span> {!sent && <span className="hi">{typed}</span>}<i className="cur" />{"\n"}
            <span className="auto">auto</span> · your model · ⚡︎
          </pre>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-2.5 p-3">
            <div className="wd-msgs">
              {sent && <div className="wd-user">{PROMPT}</div>}
              {steps.map(([verb, target, extra], i) => (
                <div key={target} className="wd-tool"><i className={done(i) ? "done" : "busy"} />{verb === "edit" ? "Edited" : "Ran"} <span className="mono">{target}</span>{extra && <b>{extra}</b>}</div>
              ))}
              {t >= T.reply && <p className="wd-say">{REPLY}</p>}
              {t >= T.reply + 0.4 && <p className="wd-commit mono">Saved in this browser · commit a41f2c</p>}
            </div>
            <div className={sent || !typed ? "wd-input" : "wd-input typing"}>
              {sent || !typed ? <span className="ph">What should it build?</span> : <span>{typed}<i className="caret" /></span>}
              <b aria-hidden="true"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M8 13V3M4 7l4-4 4 4" /></svg></b>
            </div>
          </div>
        )}
      </div>
      <div className="flex min-w-0 flex-col">
        <PaneHeader>
          <HeaderTabs value={tab} onChange={(v) => setPick(v)} options={[["preview", "Preview", Eye], ["linux", "Terminal", SquareTerminal], ["files", "Editor", CodeXml]]} />
          <span className="flex-1" />
          <button type="button" className="wd-pause" onClick={() => setPaused((p) => !p)} aria-label={paused ? "Play the demo" : "Pause the demo"}>
            {paused ? <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M5 3.5v9l7-4.5z" /></svg> : <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="4" y="3.5" width="2.6" height="9" rx="1" /><rect x="9.4" y="3.5" width="2.6" height="9" rx="1" /></svg>}
          </button>
        </PaneHeader>
        <div className="relative min-h-0 flex-1 overflow-hidden">
          {tab === "files" ? (
            <div className="flex h-full min-h-0 bg-background text-foreground">
              <div className="flex w-44 shrink-0 flex-col border-r max-[700px]:hidden">
                <div className="flex h-8 items-center gap-1 pr-1.5 pl-2 text-[12px] text-muted-foreground"><span>Files</span><FilePlus2 className="ml-auto size-3.5" /></div>
                <div className="min-h-0 flex-1 overflow-hidden pb-2">
                  {TREE.map(([depth, name, kind]) => {
                    const Icon = kind === "dir" ? FolderOpen : kind === "json" ? FileJson : kind === "tsx" || kind === "ts" ? FileCode2 : File;
                    const on = name === "page.tsx";
                    return (
                      <div key={name} style={{ paddingLeft: 8 + depth * 12 + (kind === "dir" ? 0 : 18) }} className={cn("flex w-full items-center gap-1.5 py-[3px] pr-1.5 text-[12.5px]", on ? "bg-accent text-foreground" : "text-muted-foreground")}>
                        {kind === "dir" && <ChevronRight className="size-3 shrink-0 rotate-90" />}
                        <Icon className="size-3.5 shrink-0" />
                        <span className="truncate">{name}</span>
                        {on && t < T.code && <span className="ml-auto size-1.5 shrink-0 rounded-full bg-foreground/60" />}
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex h-8 shrink-0 items-stretch border-b">
                  <div className="flex items-center gap-1.5 border-r bg-term pr-3 pl-3 text-[12px] text-foreground shadow-[inset_0_-1px_0_var(--term-bg)]"><span className="font-mono text-[11.5px]">page.tsx</span></div>
                </div>
                <div className="wd-code mono bg-term">
                  {CODE.map((l, i) => {
                    const upTo = Math.max(0, chars - STARTS[i]);
                    return <div key={i} className="ln"><em>{i + 1}</em><span><Line toks={l} upTo={upTo} />{upTo > 0 && upTo < CHARS[i] && <i className="caret" />}</span></div>;
                  })}
                </div>
              </div>
            </div>
          ) : tab === "linux" ? (
            <pre className="wd-fx h-full rounded-none">{LOG.slice(0, t >= T.preview ? LOG.length : t >= STEPS[3][3] ? 5 : t >= STEPS[2][3] ? 2 : 0).join("\n")}{"\n"}<i className="cur" /></pre>
          ) : (
            <div className="wd-preview h-full">
              {t < T.preview ? <div className="wd-blank">Your app appears here</div> : <Site shown={shown} />}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
