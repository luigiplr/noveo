"use client";
// The landing's workspace, played as the app plays it (src/components/factory): the left pane's
// fx terminal or Chat (one conversation, as in the app), and the right pane's Preview, Terminal
// and Editor tabs. It builds three kinds of app in turn, a Next.js site, a WordPress site and an
// Expo app: a prompt is typed and sent, the agent's steps tick by, and while it works the preview
// is a points picture (scenes.js, bForm): the last app's outline loosens into a turning cloud while
// the prompt is typed, then gathers into the next app's outline, and the real page fades in over it. The code itself isn't played out; the Editor shows the
// finished file when it's picked. The fx view follows fx's own terminal (fx.sh): a plain grid in
// Geist Mono, a heavy bar at the prompt, a status line under it. The panes' header and tabs are the
// app's own (PaneHeader.tsx), and the Editor is laid out like FilesPane, in the app's theme tokens
// under .dark. One clock drives it all; it runs only while on screen, has a pause button and a pick
// of the three apps, and reduced motion gets the first app finished.
import { useEffect, useRef, useState } from "react";
import ChevronRight from "lucide-react/icons/chevron-right";
import CodeXml from "lucide-react/icons/code-xml";
import Eye from "lucide-react/icons/eye";
import File from "lucide-react/icons/file";
import FileCode2 from "lucide-react/icons/file-code-corner";
import FileJson from "lucide-react/icons/file-braces";
import FilePlus2 from "lucide-react/icons/file-plus-corner";
import FolderOpen from "lucide-react/icons/folder-open";
import MessageSquare from "lucide-react/icons/message-square";
import SquareTerminal from "lucide-react/icons/square-terminal";
import { HeaderTabs, PaneHeader } from "@/components/factory/PaneHeader";
import { cn } from "@/ui/utils";
import { ProjectMark } from "@/components/factory/wp/ProjectMark";

type Tok = [string, string];
type Run = {
  label: string;
  kind: "next" | "wordpress" | "expo";
  prompt: string;
  reply: string;
  /** What the agent does, in order: [verb, target, extra, starts at (seconds)]. */
  steps: Array<[string, string, string, number]>;
  file: string;
  code: Tok[][];
  /** The project's files, as the Editor's tree shows them: [depth, name, kind]. */
  tree: Array<[number, string, "dir" | "code" | "json"]>;
  log: string[];
  Site: () => React.ReactNode;
};

// One run's timeline, in seconds: typed, sent, the page shown, the reply, the page fading out.
const T = { type: 2.2, send: 2.4, preview: 8.2, reply: 9.2, out: 12.4, loop: 13.2 };
const clamp = (x: number) => Math.min(1, Math.max(0, x));

const POTS: Array<[string, string, string, number, number]> = [
  ["Tue 7 pm", "Throwing on the wheel", "MA", 3, 8], ["Thu 7 pm", "Glazing and firing", "JR", 6, 8], ["Sat 10 am", "Hand building", "MA", 1, 10],
];
/** A pottery studio's booking site: a nav, a hero with pots, and this week's classes with spots left. */
function PotterySite() {
  return (
    <div className="ws-site">
      <div className="ws-nav"><b>Wheel and kiln</b><span>Classes</span><span>Studio</span><span>Gift cards</span><i>Book</i></div>
      <div className="ws-hero">
        <div>
          <p className="ws-h">Make something with your hands</p>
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
      <div className="ws-week">
        {POTS.map(([when, name, who, left, of]) => (
          <div key={name} className="ws-class">
            <span className="mono">{when}</span>
            <b>{name}</b>
            <div className="ws-left"><i style={{ width: `${(1 - left / of) * 100}%` }} /></div>
            <div className="ws-meta"><em>{who}</em><span>{left === 1 ? "1 spot left" : `${left} of ${of} left`}</span></div>
          </div>
        ))}
      </div>
    </div>
  );
}

const BAKES: Array<[string, string, string, string]> = [
  ["Country sourdough", "£5.50", "12 left", "#c98a4b"], ["Cardamom buns", "£3.20", "5 left", "#e0b36a"], ["Seeded rye", "£4.80", "1 left", "#8a5a36"],
];
/** A bakery's WordPress site: a nav, a banner, and today's bakes to order. */
function BakerySite() {
  return (
    <div className="ws-site ws-wp">
      <div className="ws-nav"><b>Crumb &amp; Co</b><span>Breads</span><span>Pastries</span><span>Visit</span><i>Order</i></div>
      <div className="ws-banner">
        <svg viewBox="0 0 400 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <rect width="400" height="120" fill="#ead9bf" />
          <rect y="88" width="400" height="32" fill="#d6b98f" />
          <ellipse cx="70" cy="88" rx="46" ry="22" fill="#c98a4b" /><path d="M42 80q28-12 56 0" stroke="#e8c48f" strokeWidth="3" fill="none" />
          <ellipse cx="330" cy="90" rx="40" ry="18" fill="#8a5a36" /><circle cx="300" cy="30" r="16" fill="#f4e6cf" />
        </svg>
        <div><p className="ws-h">Baked this morning</p><p>Sourdough, buns and rye from 7 am.</p></div>
      </div>
      <div className="ws-week">
        {BAKES.map(([name, price, left, c]) => (
          <div key={name} className="ws-class ws-bake">
            <span className="ws-loaf" style={{ background: c }} />
            <b>{name}</b>
            <div className="ws-meta"><span>{price}</span><span>{left}</span></div>
          </div>
        ))}
      </div>
    </div>
  );
}

const HABITS: Array<[string, boolean]> = [["Walk 20 minutes", true], ["Read 10 pages", true], ["Drink water", false], ["Stretch", false]];
/** A habit tracker in Expo, on a phone: today's streak and the habits to tick off. */
function HabitApp() {
  return (
    <div className="ws-site ws-expo">
      <div className="ws-phone">
        <i className="ws-notch" />
        <p className="ws-h">Today</p>
        <div className="ws-ring"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="42" /><circle cx="50" cy="50" r="42" pathLength="100" strokeDasharray="50 100" /></svg><span><b>12</b>day streak</span></div>
        {HABITS.map(([h, done]) => <div key={h} className={cn("ws-habit", done && "done")}><i />{h}</div>)}
      </div>
    </div>
  );
}

const RUNS: Run[] = [
  {
    label: "Next.js",
    kind: "next",
    prompt: "A booking site for my pottery studio, with classes and spots left",
    reply: "Wheel and kiln is up. Classes and spots come from a Postgres database in your browser.",
    steps: [["edit", "app/page.tsx", "+13", 2.4], ["edit", "components/week.tsx", "+64", 4.6], ["bash", "drizzle-kit migrate", "", 6.2], ["bash", "next dev --turbopack", "", 7.2]],
    file: "page.tsx",
    code: [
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
    ],
    tree: [[0, "app", "dir"], [1, "layout.tsx", "code"], [1, "page.tsx", "code"], [0, "components", "dir"], [1, "hero.tsx", "code"], [1, "week.tsx", "code"], [0, "db", "dir"], [1, "schema.ts", "code"], [0, "package.json", "json"]],
    log: ["$ drizzle-kit migrate", "  applied 0001_classes.sql", "$ next dev --turbopack", "  ▲ Next.js 16", "  ✓ Ready on http://localhost:3000", "  GET / 200 in 84ms"],
    Site: PotterySite,
  },
  {
    label: "WordPress",
    kind: "wordpress",
    prompt: "A WordPress site for my bakery, with today's bakes to order",
    reply: "Crumb & Co is up. WordPress and its database run in your browser.",
    steps: [["edit", "themes/crumb/front-page.php", "+42", 2.4], ["edit", "themes/crumb/style.css", "+88", 4.4], ["edit", "plugins/crumb-orders.php", "+57", 5.8], ["edit", "themes/crumb/functions.php", "+19", 7.0]],
    file: "front-page.php",
    code: [
      [["k", "<?php "], ["f", "get_header"], ["p", "(); ?>"]],
      [["p", "<"], ["t", "main"], ["a", " class"], ["p", "="], ["s", '"crumb"'], ["p", ">"]],
      [["p", "  <"], ["k", "?php "], ["f", "get_template_part"], ["p", "( "], ["s", "'parts/banner'"], ["p", " ); ?>"]],
      [["p", "  <"], ["k", "?php"]],
      [["x", "  $bakes"], ["p", " = "], ["k", "new "], ["f", "WP_Query"], ["p", "( [ "], ["s", "'post_type'"], ["p", " => "], ["s", "'bake'"], ["p", " ] );"]],
      [["k", "  while "], ["p", "( "], ["x", "$bakes"], ["p", "->"], ["f", "have_posts"], ["p", "() ) :"]],
      [["x", "    $bakes"], ["p", "->"], ["f", "the_post"], ["p", "();"]],
      [["p", "    "], ["f", "get_template_part"], ["p", "( "], ["s", "'parts/bake'"], ["p", " );"]],
      [["k", "  endwhile"], ["p", "; ?>"]],
      [["p", "  <"], ["k", "?php "], ["k", "echo "], ["f", "do_shortcode"], ["p", "( "], ["s", "'[crumb_order]'"], ["p", " ); ?>"]],
      [["p", "</"], ["t", "main"], ["p", ">"]],
      [["k", "<?php "], ["f", "get_footer"], ["p", "(); ?>"]],
    ],
    tree: [[0, "themes", "dir"], [1, "crumb", "dir"], [2, "front-page.php", "code"], [2, "functions.php", "code"], [2, "style.css", "code"], [0, "plugins", "dir"], [1, "crumb-orders.php", "code"]],
    log: ["WordPress: starting in this tab", "  PHP and its database run in a Web Worker", "  theme: crumb", "  plugin: crumb-orders", "  ready", "  GET / 200 in 61ms"],
    Site: BakerySite,
  },
  {
    label: "Expo",
    kind: "expo",
    prompt: "A habit tracker app for my phone, with a daily streak",
    reply: "Streaks is up, in a phone-sized preview. Publishing puts it on Vercel.",
    steps: [["edit", "app/index.tsx", "+48", 2.4], ["edit", "components/streak.tsx", "+36", 4.6], ["bash", "npx expo install expo-haptics", "", 6.0], ["bash", "expo start", "", 7.2]],
    file: "index.tsx",
    code: [
      [["k", "import "], ["p", "{ "], ["x", "View, Text"], ["p", " } "], ["k", "from "], ["s", '"react-native"'], ["p", ";"]],
      [["k", "import "], ["p", "{ "], ["x", "Streak, Habit"], ["p", " } "], ["k", "from "], ["s", '"@/components"'], ["p", ";"]],
      [["p", ""]],
      [["k", "export default function "], ["f", "Today"], ["p", "() {"]],
      [["k", "  const "], ["x", "habits"], ["p", " = "], ["f", "useHabits"], ["p", "();"]],
      [["k", "  return"], ["p", " ("]],
      [["p", "    <"], ["f", "View"], ["a", " style"], ["p", "={"], ["x", "styles.screen"], ["p", "}>"]],
      [["p", "      <"], ["f", "Streak"], ["a", " days"], ["p", "={"], ["x", "habits.streak"], ["p", "} />"]],
      [["p", "      {"], ["x", "habits.today.map"], ["p", "(("], ["x", "h"], ["p", ") => <"], ["f", "Habit"], ["a", " key"], ["p", "={"], ["x", "h.id"], ["p", "} {..."], ["x", "h"], ["p", "} />)}"]],
      [["p", "    </"], ["f", "View"], ["p", ">"]],
      [["p", "  );"]],
      [["p", "}"]],
    ],
    tree: [[0, "app", "dir"], [1, "_layout.tsx", "code"], [1, "index.tsx", "code"], [0, "components", "dir"], [1, "habit.tsx", "code"], [1, "streak.tsx", "code"], [0, "app.json", "json"], [0, "package.json", "json"]],
    log: ["$ npx expo install expo-haptics", "  added 1 package", "$ expo start", "  Starting Metro Bundler", "  Web is waiting on http://localhost:8081", "  Bundled 412 modules"],
    Site: HabitApp,
  },
];

function Code({ toks }: { toks: Tok[] }) {
  return <>{toks.map(([c, s], i) => <span key={i} className={`c-${c}`}>{s}</span>)}</>;
}

export function WorkspaceDemo() {
  // The clock runs across all three apps: run = which, t = seconds into it.
  const [clock, setClock] = useState(T.reply + 1);
  const [paused, setPaused] = useState(false);
  const [left, setLeft] = useState<"terminal" | "chat">("terminal");
  // A tab the visitor picked; the timeline keeps to Preview until then.
  const [pick, setPick] = useState<"preview" | "linux" | "files" | null>(null);
  // The outline the build starts from: a loose cloud the first time, then the app before.
  const [from, setFrom] = useState(3);
  const box = useRef<HTMLDivElement>(null);
  const scene = useRef<HTMLCanvasElement>(null);
  const jump = useRef<number | null>(null);
  const LAP = T.loop * RUNS.length;

  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || paused) return;
    let raf = 0, seen = false, last = 0, c = clock > T.reply && clock < T.loop ? 0 : clock;
    const io = new IntersectionObserver(([e]) => { seen = e!.isIntersecting; });
    if (box.current) io.observe(box.current);
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0; last = now;
      if (jump.current !== null) { c = jump.current; jump.current = null; }
      if (!seen || document.hidden) return;
      const before = Math.floor(c / T.loop);
      c = (c + dt) % LAP;
      const after = Math.floor(c / T.loop);
      if (after !== before) setFrom(before);
      setClock(c);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); io.disconnect(); };
    // The clock picks up where it was only when paused or played.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused]);

  const run = Math.floor(clock / T.loop) % RUNS.length, t = clock % T.loop, R = RUNS[run]!;
  const typed = R.prompt.slice(0, Math.round(clamp(t / T.type) * R.prompt.length));
  const sent = t >= T.send;
  const steps = R.steps.filter((s) => t >= s[3]);
  const done = (i: number) => t >= (R.steps[i + 1]?.[3] ?? T.preview);
  const built = t >= T.preview && t < T.out;
  // The picture's two stages: while the prompt is typed the last app's outline loosens into a turning
  // cloud (0-1); once it's sent the cloud gathers into this app's outline (1-2), two seconds before
  // the page shows, so the outline holds a moment.
  const prog = t < T.send ? clamp(t / T.send) : 1 + clamp((t - T.send) / (T.preview - 2.2 - T.send));

  // The points picture follows the build (sceneMount.ts forwards this to scenes.js's bForm).
  useEffect(() => {
    scene.current?.dispatchEvent(new CustomEvent("scene-set", { detail: { form: run, from, prog } }));
  }, [run, from, prog]);

  /** Shows app `k` from the start of its build. */
  const choose = (k: number) => {
    if (k === run) return;
    setFrom(run);
    const at = k * T.loop;
    jump.current = at;
    setClock(at);
    setPick(null);
  };

  const tab = pick ?? "preview";
  return (
    <div className="dark wd" ref={box}>
      <div className="wd-left flex min-w-0 flex-col border-r">
        <PaneHeader>
          <HeaderTabs value={left} onChange={setLeft} options={[["terminal", "fx", null], ["chat", "Chat", MessageSquare]]} />
        </PaneHeader>
        <div key={run} className="wd-swap flex min-h-0 flex-1 flex-col">
          {left === "terminal" ? (
            <pre className="wd-fx">
              <span className="hi">𝒇x</span> · Run /help for commands{"\n\n"}
              {sent && <><span className="bar">┃</span> <span className="hi">{R.prompt}</span>{"\n\n"}</>}
              {steps.map(([verb, target, extra], i) => (
                <span key={target}>{done(i) ? "✓" : "·"} {verb} <span className="hi">{target}</span>{extra && <span className="add"> {extra}</span>}{"\n"}</span>
              ))}
              {t >= T.reply && <>{"\n"}<span className="hi">{R.reply}</span>{"\n"}</>}
              {"\n"}<span className="bar">┃</span> {!sent && <span className="hi">{typed}</span>}<i className="cur" />{"\n"}
              <span className="auto">auto</span> · your model · ⚡︎
            </pre>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col gap-2.5 p-3">
              <div className="wd-msgs">
                {sent && <div className="wd-user">{R.prompt}</div>}
                {steps.map(([verb, target, extra], i) => (
                  <div key={target} className="wd-tool"><i className={done(i) ? "done" : "busy"} />{verb === "edit" ? "Edited" : "Ran"} <span className="mono">{target}</span>{extra && <b>{extra}</b>}</div>
                ))}
                {t >= T.reply && <p className="wd-say">{R.reply}</p>}
                {t >= T.reply + 0.4 && <p className="wd-commit mono">Saved in this browser · commit a41f2c</p>}
              </div>
              <div className={sent || !typed ? "wd-input" : "wd-input typing"}>
                {sent || !typed ? <span className="ph">What should it build?</span> : <span>{typed}<i className="caret" /></span>}
                <b aria-hidden="true"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M8 13V3M4 7l4-4 4 4" /></svg></b>
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="flex min-w-0 flex-col">
        <PaneHeader>
          <HeaderTabs value={tab} onChange={(v) => setPick(v)} options={[["preview", "Preview", Eye], ["linux", "Terminal", SquareTerminal], ["files", "Editor", CodeXml]]} />
          <span className="flex-1" />
          <div className="wd-runs" role="group" aria-label="Kind of app">
            {RUNS.map((r, k) => <button key={r.label} type="button" aria-pressed={k === run} onClick={() => choose(k)}><ProjectMark kind={r.kind} className="size-3" />{r.label}</button>)}
          </div>
          <button type="button" className="wd-pause" onClick={() => setPaused((p) => !p)} aria-label={paused ? "Play the demo" : "Pause the demo"}>
            {paused ? <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M5 3.5v9l7-4.5z" /></svg> : <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="4" y="3.5" width="2.6" height="9" rx="1" /><rect x="9.4" y="3.5" width="2.6" height="9" rx="1" /></svg>}
          </button>
        </PaneHeader>
        <div className="relative min-h-0 flex-1 overflow-hidden">
          {/* Always there (the scenes find it once, at load); shown under the Preview tab while it builds. */}
          <div className="wd-build" data-on={tab === "preview" ? "true" : undefined} aria-hidden="true">
            <canvas ref={scene} data-scene="bForm" />
            <span>{sent ? `Building with ${R.label}…` : "Your app appears here"}</span>
          </div>
          {tab === "files" ? (
            <div className="flex h-full min-h-0 bg-background text-foreground">
              <div className="flex w-44 shrink-0 flex-col border-r max-[700px]:hidden">
                <div className="flex h-8 items-center gap-1 pr-1.5 pl-2 text-[12px] text-muted-foreground"><span>Files</span><FilePlus2 className="ml-auto size-3.5" /></div>
                <div className="min-h-0 flex-1 overflow-hidden pb-2">
                  {R.tree.map(([depth, name, kind]) => {
                    const Icon = kind === "dir" ? FolderOpen : kind === "json" ? FileJson : kind === "code" ? FileCode2 : File;
                    const on = name === R.file;
                    return (
                      <div key={name} style={{ paddingLeft: 8 + depth * 12 + (kind === "dir" ? 0 : 18) }} className={cn("flex w-full items-center gap-1.5 py-[3px] pr-1.5 text-[12.5px]", on ? "bg-accent text-foreground" : "text-muted-foreground")}>
                        {kind === "dir" && <ChevronRight className="size-3 shrink-0 rotate-90" />}
                        <Icon className="size-3.5 shrink-0" />
                        <span className="truncate">{name}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex h-8 shrink-0 items-stretch border-b">
                  <div className="flex items-center gap-1.5 border-r bg-term pr-3 pl-3 text-[12px] text-foreground shadow-[inset_0_-1px_0_var(--term-bg)]"><span className="font-mono text-[11.5px]">{R.file}</span></div>
                </div>
                <div className="wd-code mono bg-term">
                  {R.code.map((l, i) => <div key={i} className="ln"><em>{i + 1}</em><span><Code toks={l} /></span></div>)}
                </div>
              </div>
            </div>
          ) : tab === "linux" ? (
            <pre className="wd-fx h-full rounded-none">{R.log.slice(0, t >= T.preview ? R.log.length : t >= R.steps[3]![3] ? 5 : t >= R.steps[2]![3] ? 2 : 0).join("\n")}{"\n"}<i className="cur" /></pre>
          ) : (
            <div key={run} className="wd-preview h-full" data-on={built ? "true" : undefined}>
              {t >= T.preview && <R.Site />}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
