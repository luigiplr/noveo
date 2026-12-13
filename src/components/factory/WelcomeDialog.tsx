// The first-visit welcome, full screen on an opaque ground: three steps over one three.js
// picture (welcomeScene.ts, loaded with three only now). Without WebGL each step falls back
// to a small CSS picture. Loaded lazily by Welcome.tsx; the app (and Linux) keeps starting
// behind it.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Dialog as DialogPrimitive, Tabs as TabsPrimitive } from "radix-ui";
import { Button } from "@/components/ui/button";
import { useFactory } from "@/ui/factory";
import { useTheme } from "@/ui/theme";
import { PRESETS, problems } from "@/ui/settings";
import { cn } from "@/ui/utils";
import { closeWelcome, coverApp, type WelcomePhase } from "./Welcome";
import type { WelcomeScene } from "./welcomeScene";
import { Wordmark } from "./Wordmark";

type Step = { title: string; body: string; note?: string; art: () => ReactNode };

/** The providers Settings offers here (its registry decides; ChatGPT sign-in can be off). */
const offered = () => PRESETS.filter((p) => p.available?.() ?? true).map((p) => p.id as string);

/** Step 3's body, naming only providers that work here. */
function providerCopy() {
  const ids = offered();
  const names = ([["openai", "OpenAI"], ["anthropic", "Anthropic"], ["moonshot", "Kimi"], ["openrouter", "OpenRouter"]] as const)
    .filter(([id]) => ids.includes(id))
    .map(([, name]) => name);
  const how = ids.includes("oauth-openai") ? "Sign in with ChatGPT or paste a key" : "Paste a key";
  return `v0id doesn't sell AI credits. ${how} from ${[...names, "any OpenAI-compatible server"].join(", ").replace(/, ([^,]+)$/, " or $1")}.`;
}

const STEPS: Step[] = [
  {
    title: "Describe an app and watch it run.",
    body: "The agent builds it while the preview beside the chat updates.",
    art: () => <ChatToPreview />,
  },
  {
    title: "Your work stays in your browser.",
    body: "No sign-up. Your code and chats are saved here, and we never see them. The first start takes a moment.",
    art: () => <InTab />,
  },
  {
    title: "Use the AI you already pay for.",
    body: providerCopy(),
    note: "Your key stays in this browser.",
    art: () => <OwnModel />,
  },
];

export default function WelcomeDialog({ phase, onOpenSettings }: { phase: WelcomePhase; onOpenSettings: () => void }) {
  const [i, setI] = useState(0);
  const [dir, setDir] = useState<1 | -1>(1);
  const primary = useRef<HTMLButtonElement>(null);
  const needsModel = useFactory((s) => problems(s.settings).some((p) => p.level === "error"));
  const last = i === STEPS.length - 1;
  const leaving = phase === "leaving";
  const { resolved } = useTheme();
  const stage = useRef<HTMLDivElement>(null);
  const scene = useRef<WelcomeScene | null>(null);
  const [gl, setGl] = useState<"loading" | "on" | "off">("loading");

  // One renderer for all three steps; three.js loads now, never for a returning visitor.
  useEffect(() => {
    let gone = false;
    void import("./welcomeScene")
      .then(({ createWelcomeScene }) => {
        if (gone || !stage.current) return;
        scene.current = createWelcomeScene(stage.current, { reduced: matchMedia("(prefers-reduced-motion: reduce)").matches, providers: offered() });
        setGl("on");
      })
      .catch((e) => { console.warn("[factory] the welcome has no WebGL", e); if (!gone) setGl("off"); });
    return () => { gone = true; scene.current?.dispose(); scene.current = null; };
  }, []);
  useEffect(() => { scene.current?.setStep(i); }, [i, gl]);
  useEffect(() => {
    if (!scene.current) return;
    const css = getComputedStyle(document.documentElement);
    scene.current.setColors(css.getPropertyValue("--foreground").trim(), css.getPropertyValue("--agent").trim(), resolved === "dark");
  }, [resolved, gl]);

  const go = (n: number) => {
    const next = Math.max(0, Math.min(STEPS.length - 1, n));
    if (next === i) return;
    setDir(next > i ? 1 : -1);
    setI(next);
  };

  // Hide the app under the welcome once it has faded in (it is opaque from then on).
  useEffect(() => {
    const t = setTimeout(coverApp, 320);
    return () => clearTimeout(t);
  }, []);

  const moved = useRef(false);
  useEffect(() => {
    // The first focus is the dialog's own; no ring until the visitor uses the keyboard.
    // Keep focus on the step dots when they were used; otherwise on the main button.
    if (!document.activeElement?.closest("[role=tablist]")) primary.current?.focus({ preventScroll: true, focusVisible: moved.current } as FocusOptions);
    moved.current = true;
  }, [i]);

  const finish = () => closeWelcome(needsModel ? onOpenSettings : undefined);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "ArrowRight") { e.preventDefault(); go(i + 1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); go(i - 1); }
  };

  const step = STEPS[i];
  return (
    <DialogPrimitive.Root open onOpenChange={(o) => { if (!o) closeWelcome(); }}>
      <DialogPrimitive.Portal>
        <style>{CSS}</style>
        <DialogPrimitive.Content
          aria-describedby="welcome-body"
          onOpenAutoFocus={(e) => { e.preventDefault(); primary.current?.focus({ focusVisible: false } as FocusOptions); }}
          onKeyDown={onKeyDown}
          data-leaving={leaving || undefined}
          className="wl-root fixed inset-0 z-[60] flex flex-col overflow-y-auto bg-background text-foreground outline-none"
        >
          <div aria-hidden className="wl-ground pointer-events-none absolute inset-0" />

          <header className="relative flex h-14 shrink-0 items-center justify-between px-5 sm:px-8">
            <div className="flex items-center gap-2">
              <svg viewBox="0 0 64 64" className="size-5" aria-hidden fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round">
                <circle cx="32" cy="32" r="17" />
                <path d="M47.5 8.5 16.5 55.5" />
              </svg>
              <Wordmark className="text-[13.5px] font-medium tracking-tight" />
            </div>
            {!last && (
              <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-foreground" onClick={() => closeWelcome()}>
                Skip
              </Button>
            )}
          </header>

          <main className="relative mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-center px-6 pt-2 pb-10">
            <div ref={stage} aria-hidden className="wl-art relative mb-9 aspect-[16/10] w-full overflow-hidden rounded-xl border bg-surface">
              {gl === "off" && <div key={i} className="wl-step absolute inset-0">{step.art()}</div>}
            </div>
            <div
              key={i}
              className={cn("wl-step", dir === 1 ? "wl-from-right" : "wl-from-left")}
            >
              <p className="mb-2.5 font-mono text-[11px] tracking-wide text-muted-foreground tabular-nums">
                {i + 1} / {STEPS.length}
              </p>
              <DialogPrimitive.Title className="text-[26px] leading-[1.15] font-semibold tracking-[-0.02em] text-balance sm:text-[28px]">
                {step.title}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description id="welcome-body" className="mt-3 text-[15px] leading-relaxed text-pretty text-muted-foreground">
                {step.body}
              </DialogPrimitive.Description>
              {step.note && <p className="mt-2.5 text-[12.5px] text-muted-foreground/80">{step.note}</p>}
            </div>

            <div className="mt-10 flex items-center gap-3">
              {/* The step indicator is Radix Tabs: roving focus and arrow keys come with it. */}
              <TabsPrimitive.Root value={String(i)} onValueChange={(v) => go(Number(v))} activationMode="automatic">
              <TabsPrimitive.List className="flex items-center gap-1.5" aria-label="Steps">
                {STEPS.map((s, n) => (
                  <TabsPrimitive.Trigger
                    key={n}
                    value={String(n)}
                    aria-label={`Step ${n + 1}: ${s.title}`}
                    className="group flex h-6 items-center rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  >
                    <span
                      className={cn(
                        "block h-1.5 rounded-full transition-all duration-300 motion-reduce:transition-none",
                        n === i ? "w-6 bg-foreground" : "w-1.5 bg-foreground/20 group-hover:bg-foreground/40",
                      )}
                    />
                  </TabsPrimitive.Trigger>
                ))}
              </TabsPrimitive.List>
              </TabsPrimitive.Root>
              <div className="ml-auto flex items-center gap-2">
                {i > 0 && (
                  <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-foreground" onClick={() => go(i - 1)} aria-label="Back">
                    <ArrowLeft />
                  </Button>
                )}
                {last ? (
                  <Button ref={primary} className="h-10 px-5" onClick={finish}>
                    {needsModel ? "Choose a model" : "Start building"}
                  </Button>
                ) : (
                  <Button ref={primary} className="h-10 px-5" onClick={() => go(i + 1)}>
                    Next <ArrowRight />
                  </Button>
                )}
              </div>
            </div>
            {last && needsModel && (
              <button
                type="button"
                onClick={() => closeWelcome()}
                className="mt-4 self-end text-[12.5px] text-muted-foreground underline decoration-border underline-offset-4 outline-none hover:text-foreground hover:decoration-foreground focus-visible:text-foreground"
              >
                Look around first
              </button>
            )}
          </main>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Step 1: a prompt in the chat, then the app appearing in the preview beside it. */
function ChatToPreview() {
  return (
    <div className="absolute inset-0 flex gap-2.5 p-3.5" aria-hidden>
      <div className="flex w-[38%] flex-col gap-1.5 rounded-lg border bg-background p-2">
        <span className="wl-in ml-auto h-4 w-[78%] rounded-md bg-foreground/85" style={{ "--d": "0s" } as React.CSSProperties} />
        <span className="wl-in h-1.5 w-[70%] rounded-full bg-agent/60" style={{ "--d": ".7s" } as React.CSSProperties} />
        <span className="wl-in h-1.5 w-[52%] rounded-full bg-foreground/15" style={{ "--d": ".9s" } as React.CSSProperties} />
        <span className="wl-in h-1.5 w-[62%] rounded-full bg-foreground/15" style={{ "--d": "1.1s" } as React.CSSProperties} />
        <div className="mt-auto flex h-5 items-center rounded-md border px-1.5">
          <span className="wl-caret h-2.5 w-px bg-foreground/60" />
        </div>
      </div>
      <div className="flex flex-1 flex-col overflow-hidden rounded-lg border bg-background">
        <div className="flex h-4 shrink-0 items-center gap-1 border-b px-1.5">
          <span className="size-1 rounded-full bg-foreground/20" />
          <span className="size-1 rounded-full bg-foreground/20" />
          <span className="size-1 rounded-full bg-foreground/20" />
        </div>
        <div className="flex flex-1 flex-col gap-1.5 p-2.5">
          <span className="wl-in h-2.5 w-[46%] rounded-sm bg-foreground/80" style={{ "--d": "1.4s" } as React.CSSProperties} />
          <span className="wl-in h-1.5 w-[70%] rounded-full bg-foreground/15" style={{ "--d": "1.6s" } as React.CSSProperties} />
          <div className="mt-1 grid flex-1 grid-cols-2 gap-1.5">
            <span className="wl-in rounded-md border bg-surface" style={{ "--d": "1.9s" } as React.CSSProperties} />
            <span className="wl-in rounded-md border bg-surface" style={{ "--d": "2.1s" } as React.CSSProperties} />
          </div>
          <span className="wl-in h-4 w-[34%] rounded-md bg-agent" style={{ "--d": "2.4s" } as React.CSSProperties} />
        </div>
      </div>
    </div>
  );
}

/** Step 2: the mark drawing itself inside a browser tab while a start-up bar fills. */
function InTab() {
  return (
    <div className="absolute inset-0 flex items-center justify-center p-3.5" aria-hidden>
      <div className="flex h-full w-[78%] flex-col overflow-hidden rounded-lg border bg-background">
        <div className="flex h-5 shrink-0 items-end gap-1 border-b bg-surface px-2">
          <span className="mb-1.5 size-1 rounded-full bg-foreground/20" />
          <span className="mb-1.5 size-1 rounded-full bg-foreground/20" />
          <span className="mb-1.5 size-1 rounded-full bg-foreground/20" />
          <span className="ml-1.5 flex h-3.5 w-16 items-center gap-1 rounded-t-md border border-b-0 bg-background px-1.5">
            <svg viewBox="0 0 64 64" className="size-2" fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round">
              <circle cx="32" cy="32" r="17" />
              <path d="M47.5 8.5 16.5 55.5" />
            </svg>
            <span className="h-1 flex-1 rounded-full bg-foreground/15" />
          </span>
        </div>
        <div className="flex flex-1 flex-col items-center justify-center gap-4">
          <svg viewBox="0 0 64 64" className="size-14" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round">
            <circle className="wl-draw" pathLength={1} cx="32" cy="32" r="17" transform="rotate(-90 32 32)" />
            <path className="wl-draw wl-draw-late" pathLength={1} d="M47.5 8.5 16.5 55.5" />
          </svg>
          <span className="h-1 w-[46%] overflow-hidden rounded-full bg-foreground/10">
            <span className="wl-fill block h-full rounded-full bg-agent" />
          </span>
        </div>
      </div>
    </div>
  );
}

/** Step 3: the tab on the left; only a model call travels out to the providers. */
function OwnModel() {
  const providers = ["ChatGPT", "OpenAI", "Anthropic", "Kimi"];
  return (
    <div className="absolute inset-0 flex items-center gap-0 p-3.5 pl-5" aria-hidden>
      <div className="flex aspect-square w-[30%] shrink-0 items-center justify-center rounded-lg border bg-background">
        <svg viewBox="0 0 64 64" className="size-[42%]" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round">
          <circle cx="32" cy="32" r="17" />
          <path d="M47.5 8.5 16.5 55.5" />
        </svg>
      </div>
      <div className="relative mx-1 h-px flex-1 bg-[repeating-linear-gradient(90deg,var(--border)_0_4px,transparent_4px_8px)]">
        <span className="wl-packet absolute top-1/2 left-0 size-1.5 -translate-y-1/2 rounded-full bg-agent" />
      </div>
      <div className="flex w-[38%] shrink-0 flex-col gap-1.5">
        {providers.map((p, n) => (
          <span
            key={p}
            className={cn(
              "wl-pick flex h-6 items-center gap-1.5 rounded-md border bg-background px-2 text-[10px] font-medium text-muted-foreground",
            )}
            style={{ "--d": `${n * 1.2}s` } as React.CSSProperties}
          >
            <span className="size-1.5 shrink-0 rounded-full bg-foreground/20" />
            {p}
          </span>
        ))}
      </div>
    </div>
  );
}

// Kept here so the returning visitor's stylesheet carries none of it.
const CSS = `
.wl-root { animation: wl-enter .42s cubic-bezier(.2,.7,.2,1) both; }
.wl-root[data-leaving] { animation: wl-leave .46s cubic-bezier(.4,0,.2,1) both; pointer-events: none; }
@keyframes wl-enter { from { opacity: 0; } to { opacity: 1; } }
@keyframes wl-leave { from { opacity: 1; transform: none; } to { opacity: 0; transform: scale(1.012); } }
.wl-ground {
  background:
    radial-gradient(60rem 36rem at 50% -10%, color-mix(in oklch, var(--agent) 7%, transparent), transparent 70%),
    radial-gradient(40rem 30rem at 50% 115%, color-mix(in oklch, var(--foreground) 4%, transparent), transparent 70%);
}
.wl-art { box-shadow: 0 1px 0 color-mix(in oklch, var(--foreground) 4%, transparent), 0 24px 48px -28px color-mix(in oklch, var(--foreground) 22%, transparent); }
/* Step 3's provider tiles: glass, a monochrome mark, placed in 3D by the scene. */
.wl-tiles { position: absolute; inset: 0; }
.wl-tile {
  position: absolute; left: 0; top: 0; display: flex; align-items: center; gap: 7px; white-space: nowrap;
  padding: 8px 11px 8px 9px; border-radius: 11px; will-change: transform, opacity; cursor: default;
  font: 500 11px/1 var(--font-sans); letter-spacing: -0.005em; color: var(--muted-foreground);
  background: color-mix(in oklch, var(--background) 58%, transparent);
  -webkit-backdrop-filter: blur(10px) saturate(1.3); backdrop-filter: blur(10px) saturate(1.3);
  border: 1px solid color-mix(in oklch, var(--foreground) 11%, transparent);
  box-shadow: inset 0 1px 0 color-mix(in oklch, var(--foreground) 7%, transparent), 0 10px 24px -14px rgb(0 0 0 / .45);
  transition: color .4s, border-color .4s, background .4s, box-shadow .4s;
}
.wl-tile svg { width: 15px; height: 15px; fill: currentColor; opacity: .5; transition: opacity .4s; flex: none; }
.wl-tile svg[fill="none"] { fill: none; }
.wl-tile[data-on="1"] {
  color: var(--foreground); background: color-mix(in oklch, var(--background) 78%, transparent);
  border-color: color-mix(in oklch, var(--agent) 55%, transparent);
  box-shadow: inset 0 1px 0 color-mix(in oklch, var(--foreground) 9%, transparent), 0 0 0 3px color-mix(in oklch, var(--agent) 14%, transparent), 0 14px 32px -12px color-mix(in oklch, var(--agent) 50%, transparent);
}
.wl-tile[data-on="1"] svg { opacity: 1; }
.wl-tiles[data-narrow="1"] .wl-tile { padding: 7px 9px 7px 8px; font-size: 10.5px; gap: 6px; }
.wl-step { animation: wl-step .36s cubic-bezier(.2,.7,.2,1) both; }
.wl-from-right { --wl-x: 14px; }
.wl-from-left { --wl-x: -14px; }
@keyframes wl-step { from { opacity: 0; transform: translateX(var(--wl-x)); } to { opacity: 1; transform: none; } }

.wl-in { animation: wl-in 6s cubic-bezier(.2,.7,.2,1) var(--d, 0s) infinite both; }
@keyframes wl-in {
  0% { opacity: 0; transform: translateY(3px); }
  7%, 78% { opacity: 1; transform: none; }
  88%, 100% { opacity: 0; transform: none; }
}
.wl-caret { animation: wl-blink 1s steps(1) infinite; }
@keyframes wl-blink { 50% { opacity: 0; } }

.wl-draw { stroke-dasharray: 1; animation: wl-draw 4.8s cubic-bezier(.6,0,.2,1) infinite both; }
.wl-draw-late { animation-name: wl-draw-late; }
@keyframes wl-draw { 0% { stroke-dashoffset: 1; } 35%, 85% { stroke-dashoffset: 0; opacity: 1; } 100% { stroke-dashoffset: 0; opacity: 0; } }
@keyframes wl-draw-late { 0%, 30% { stroke-dashoffset: 1; } 52%, 85% { stroke-dashoffset: 0; opacity: 1; } 100% { stroke-dashoffset: 0; opacity: 0; } }
.wl-fill { animation: wl-fill 4.8s cubic-bezier(.4,0,.2,1) infinite both; transform-origin: left; }
@keyframes wl-fill { 0% { transform: scaleX(0); } 60%, 85% { transform: scaleX(1); opacity: 1; } 100% { transform: scaleX(1); opacity: 0; } }

.wl-packet { animation: wl-packet 2.4s cubic-bezier(.5,0,.5,1) infinite both; }
@keyframes wl-packet { 0% { left: 0; opacity: 0; } 15% { opacity: 1; } 85% { opacity: 1; } 100% { left: calc(100% - 6px); opacity: 0; } }
.wl-pick { animation: wl-pick 4.8s ease var(--d, 0s) infinite both; }
@keyframes wl-pick {
  0%, 25%, 100% { border-color: var(--border); color: var(--muted-foreground); }
  5%, 20% { border-color: var(--agent); color: var(--foreground); }
}

@media (prefers-reduced-motion: reduce) {
  .wl-root, .wl-root[data-leaving], .wl-step { animation: none; }
  .wl-root[data-leaving] { opacity: 0; }
  .wl-tile, .wl-tile svg { transition: none; }
  .wl-in, .wl-caret, .wl-draw, .wl-fill, .wl-packet, .wl-pick { animation: none; }
  .wl-packet { left: 50%; }
}
`;
