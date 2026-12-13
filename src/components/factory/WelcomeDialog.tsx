// The first-visit welcome, full screen on an opaque ground: five steps over one three.js
// picture (welcomeScene.ts, loaded with three only now). The fourth is the Terms of Use and
// Privacy Policy, agreed to before anything is connected; the last is where you connect a
// model. Without WebGL each step falls back to a small CSS picture. Loaded lazily by
// Welcome.tsx; the app (and Linux) keeps starting behind it.
import type { SettingsPage } from "./SettingsDialog";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check, ChevronLeft, ChevronRight, KeyRound, Loader2 } from "lucide-react";
import useEmblaCarousel from "embla-carousel-react";
import Fade from "embla-carousel-fade";
import { Checkbox as CheckboxPrimitive, Dialog as DialogPrimitive, Tabs as TabsPrimitive } from "radix-ui";
import { acceptTerms, termsAccepted } from "@/legal";
import { Button } from "@/components/ui/button";
import { openJoin } from "./collab/JoinDialog";
import { updateSettings, useFactory } from "@/ui/factory";
import { signInProviders, type DeviceCode, type OAuthProvider } from "@/ui/oauth";
import { useSignIn } from "@/ui/useSignIn";
import { useTheme } from "@/ui/theme";
import { configFor, PRESETS, problems, providerLabel, saveProviderConfig, type PresetId } from "@/ui/settings";
import { cn } from "@/ui/utils";
import { closeWelcome, coverApp, type WelcomePhase } from "./Welcome";
import type { WelcomeScene } from "./welcomeScene";
import { ProviderIcon } from "./ProviderIcon";
import { Mark } from "./Mark";
import { Wordmark } from "./Wordmark";

type Step = { title: string; body: string; note?: string; art: () => ReactNode };

/** The providers Settings offers here (its registry decides; ChatGPT sign-in can be off). */
const offered = () => PRESETS.filter((p) => p.available?.() ?? true).map((p) => p.id as string);

const STEPS: Step[] = [
  {
    title: "Describe an app and watch it run.",
    body: "The agent builds it while the preview beside the chat updates.",
    art: () => <ChatToPreview />,
  },
  {
    title: "It all runs in this tab.",
    body: "Noveo starts a Linux machine inside your browser, and the AI builds your app on it. None of it runs on our servers, and your code and chats stay here.",
    note: "No sign-up. The first start takes a moment.",
    art: () => <InTab />,
  },
  {
    title: "Use the AI you already pay for.",
    body: "Noveo doesn't sell AI credits. Use your own account or key, and you pay your provider directly.",
    note: "Your key stays in this browser.",
    art: () => <OwnModel />,
  },
  {
    title: "Before you start.",
    body: "Your AI account runs under your provider's terms. What you build and deploy is your responsibility, and Noveo comes with no warranty.",
    art: () => <TermsArt />,
  },
  {
    title: "Connect your AI.",
    body: "Sign in with an account you already have.",
    art: () => <OwnModel />,
  },
];
const TERMS = STEPS.length - 2;
const CONNECT = STEPS.length - 1;

/** onOpenSettings("providers") opens Settings on the Model page with the provider list open. */
export default function WelcomeDialog({ phase, onOpenSettings }: { phase: WelcomePhase; onOpenSettings: (page?: SettingsPage) => void }) {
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
  const [agreed, setAgreed] = useState(termsAccepted);

  // One renderer for all three steps; three.js loads now, never for a returning visitor.
  useEffect(() => {
    let gone = false;
    void import("./welcomeScene")
      .then(({ createWelcomeScene }) => {
        if (gone || !stage.current) return;
        scene.current = createWelcomeScene(stage.current, { reduced: matchMedia("(prefers-reduced-motion: reduce)").matches, providers: offered() });
        if (import.meta.env.DEV) Object.assign(window, { __welcomeScene: scene.current }); // for the screenshot scripts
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

  // Nothing past the terms until they are agreed to.
  const go = (n: number) => {
    const next = Math.max(0, Math.min(agreed ? STEPS.length - 1 : TERMS, n));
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

  const finish = () => closeWelcome();
  /** Keys and self-hosted servers live in Settings: leave the welcome (it counts as seen) and open it there. */
  const useKey = () => closeWelcome(() => onOpenSettings("providers"));
  const onConnected = () => scene.current?.connect();
  useEffect(() => { if (i === CONNECT) scene.current?.setConnected(!needsModel); }, [i, needsModel, gl]);
  useEffect(() => { scene.current?.setAccepted(agreed); }, [agreed, gl]);
  const agree = (on: boolean) => { acceptTerms(on); setAgreed(on); };
  /** Leaving (Escape, the close request) goes to the terms first when they aren't agreed to. */
  const leave = () => (agreed ? closeWelcome() : go(TERMS));

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "ArrowRight") { e.preventDefault(); go(i + 1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); go(i - 1); }
  };

  const step = STEPS[i];
  return (
    <DialogPrimitive.Root open onOpenChange={(o) => { if (!o) leave(); }}>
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
              <Mark className="size-5" color />
              <Wordmark className="text-[13.5px] font-medium tracking-tight" />
            </div>
            {i < TERMS && (
              <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-foreground" onClick={() => go(agreed ? CONNECT : TERMS)}>
                Skip
              </Button>
            )}
          </header>

          <main className="relative mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-center px-6 pt-2 pb-10">
            <div ref={stage} aria-hidden className={cn("wl-art relative w-full overflow-hidden rounded-xl border bg-surface", i >= TERMS ? "mb-7 aspect-[2/1]" : "mb-9 aspect-[16/10]")}>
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
              {i === TERMS && <Agree agreed={agreed} onChange={agree} />}
              {i === CONNECT && <Connect needsModel={needsModel} onConnected={onConnected} onUseKey={useKey} onSettingsSignIn={(id) => closeWelcome(() => onOpenSettings(`signin:${id}`))} />}
            </div>

            <div className={cn("flex items-center gap-3", i >= TERMS ? "mt-7" : "mt-10")}>
              {/* The step indicator is Radix Tabs: roving focus and arrow keys come with it. */}
              <TabsPrimitive.Root value={String(i)} onValueChange={(v) => go(Number(v))} activationMode="automatic">
              <TabsPrimitive.List className="flex items-center gap-1.5" aria-label="Steps">
                {STEPS.map((s, n) => (
                  <TabsPrimitive.Trigger
                    key={n}
                    value={String(n)}
                    aria-label={`Step ${n + 1}: ${s.title}`}
                    disabled={n > TERMS && !agreed}
                    className="group flex h-6 items-center rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed"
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
              {i === CONNECT && needsModel && (
                <button
                  type="button"
                  onClick={() => closeWelcome()}
                  className="ml-1 rounded-md px-2 py-1 text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  Skip for now
                </button>
              )}
              {i === CONNECT && (
                <button
                  type="button"
                  onClick={() => { closeWelcome(); openJoin(); }}
                  className="rounded-md px-2 py-1 text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  Join a session
                </button>
              )}
              <div className="ml-auto flex items-center gap-2">
                {i > 0 && (
                  <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-foreground" onClick={() => go(i - 1)} aria-label="Back">
                    <ArrowLeft />
                  </Button>
                )}
                {last ? (
                  !needsModel && (
                    <Button ref={primary} className="h-10 px-5" onClick={finish}>
                      Start building
                    </Button>
                  )
                ) : (
                  <Button
                    ref={primary}
                    className="h-10 px-5 transition-colors disabled:border disabled:border-border disabled:bg-transparent disabled:text-muted-foreground disabled:opacity-100"
                    onClick={() => go(i + 1)}
                    disabled={i === TERMS && !agreed}
                  >
                    {i === TERMS ? "Continue" : "Next"} <ArrowRight />
                  </Button>
                )}
              </div>
            </div>
          </main>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Step 4: the agreement, with the Terms and the Privacy Policy a click away (a new tab). */
function Agree({ agreed, onChange }: { agreed: boolean; onChange: (on: boolean) => void }) {
  const link = "font-medium text-foreground underline decoration-foreground/25 underline-offset-[3px] transition-colors hover:decoration-foreground/70";
  return (
    <label className="-mx-3 mt-6 flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 transition-colors duration-200 hover:bg-foreground/[0.04]">
      <CheckboxPrimitive.Root
        checked={agreed}
        onCheckedChange={(v) => onChange(v === true)}
        className="peer grid size-[18px] shrink-0 place-items-center rounded-[5px] border border-foreground/30 bg-background outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[state=checked]:border-agent data-[state=checked]:bg-agent"
      >
        <CheckboxPrimitive.Indicator forceMount className="wl-tick text-white data-[state=unchecked]:opacity-0">
          <Check className="size-3" strokeWidth={3.2} />
        </CheckboxPrimitive.Indicator>
      </CheckboxPrimitive.Root>
      <span className="text-[14px] leading-snug text-muted-foreground transition-colors peer-data-[state=checked]:text-foreground/90">
        I agree to the{" "}
        <a href="/terms" target="_blank" rel="noopener" className={link} onClick={(e) => e.stopPropagation()}>Terms</a>
        {" "}and the{" "}
        <a href="/privacy" target="_blank" rel="noopener" className={link} onClick={(e) => e.stopPropagation()}>Privacy Policy</a>.
      </span>
    </label>
  );
}

/** Step 4 without WebGL: a page of lines, sealed once agreed (the scene's picture, still). */
function TermsArt() {
  return (
    <div className="absolute inset-0 flex items-center justify-center p-3.5" aria-hidden>
      <div className="relative flex aspect-[1/1.42] h-[86%] flex-col gap-1.5 rounded-lg border bg-background p-3.5">
        <span className="mb-1 h-2 w-[48%] rounded-full bg-foreground/50" />
        {[92, 86, 90, 60, 0, 88, 82, 52].map((w, n) => (w ? <span key={n} className="h-1 rounded-full bg-foreground/15" style={{ width: `${w}%` }} /> : <span key={n} className="h-1.5" />))}
        <span className="mt-auto h-px w-[40%] bg-foreground/30" />
        <span className="absolute right-3 bottom-3 grid size-7 place-items-center rounded-full border-2 border-agent/70 text-agent">
          <Check className="size-3.5" strokeWidth={3} />
        </span>
      </div>
    </div>
  );
}

/** Step 5: sign-in tiles from the OAuth registry, or the source already in use. */
/** A sign-in's colour, shown on its mark when pointed at; the rest stay monochrome. */
const BRAND: Record<string, string> = {
  "oauth-anthropic": "#d97757", "oauth-openai": "#10a37f", "oauth-openrouter": "#6467f2", "oauth-huggingface": "#ff9d00",
  "oauth-vercel": "var(--foreground)", "oauth-eurouter": "#2f6bff", "oauth-pollinations": "#16a34a",
};
/** Anthropic leads: most come for Claude. */
const LEAD = ["oauth-anthropic"];

function Connect({ needsModel, onConnected, onUseKey, onSettingsSignIn }: { needsModel: boolean; onConnected: () => void; onUseKey: () => void; onSettingsSignIn: (id: string) => void }) {
  // A sign-in with a warning (Anthropic's copy-code one) runs in Settings, whose steps show the warning first.
  const providers = signInProviders();
  const settings = useFactory((s) => s.settings);
  const active = settings.unset ? null : settings.preset;
  const [, setTick] = useState(0);
  const [code, setCode] = useState<DeviceCode | null>(null);
  useEffect(() => {
    const offs = providers.map((p) => p.onChange(() => setTick((t) => t + 1)));
    return () => offs.forEach((off) => off());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // As Settings' quick sign-in does: the provider becomes the source.
  const activate = (id: string) => {
    const next = configFor(id as PresetId);
    updateSettings(next);
    saveProviderConfig(next);
    onConnected();
  };
  // The shared sign-in start (src/ui/useSignIn.ts): straight from the click, so its pop-up opens;
  // it lets go if the pop-up is closed unfinished, and another click starts over.
  const { busy, failure: failed, start } = useSignIn((p) => activate(p.id));
  const failure = failed && busy === null ? failed : null;
  function signIn(p: OAuthProvider) {
    if (p.status().signedIn) return activate(p.id);
    if (p.warning || p.flow === "paste") return onSettingsSignIn(p.id);
    setCode(null);
    start(p, { onDeviceCode: setCode });
  }

  // The source in use leads the grid, connected; a source that isn't a sign-in (Aperture
  // here, a saved key) gets a tile of its own. The rest stay clickable, to switch.
  const current = needsModel ? null : active;
  const other = current && !providers.some((p) => p.id === current) ? current : null;
  const rank = (id: string) => (id === current ? -2 : LEAD.includes(id) ? -1 : 0);
  const ordered = [...providers].sort((a, b) => rank(a.id) - rank(b.id));
  // Four tiles a page (Embla: swipe and drag; Fade instead of the slide with reduced motion).
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [viewport, embla] = useEmblaCarousel({ align: "start", duration: 22, watchDrag: !reduced }, reduced ? [Fade()] : []);
  const [page, setPage] = useState(0);
  useEffect(() => {
    if (!embla) return;
    const on = () => setPage(embla.selectedScrollSnap());
    embla.on("select", on);
    return () => { embla.off("select", on); };
  }, [embla]);
  const tileClass = "wl-conn group flex h-[58px] min-w-0 items-center gap-2.5 rounded-xl border px-3 text-left outline-none transition-[transform,background-color,border-color,box-shadow] duration-200 focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-45 motion-reduce:transition-none";
  const tiles: ReactNode[] = [];
  if (other)
    tiles.push(
      <div key="current" data-on className={tileClass} aria-label={`${providerLabel(settings)}: connected`}>
        <ProviderIcon id={other} className="size-5 opacity-100" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-medium">{providerLabel(settings).replace("Tailscale ", "")}</span>
          <span className="block truncate text-[11.5px] text-muted-foreground">Connected</span>
        </span>
        <Check className="size-4 shrink-0 text-ok" />
      </div>,
    );
  for (const p of ordered) {
    const st = p.status();
    const on = current === p.id;
    tiles.push(
      <button
        key={p.id}
        type="button"
        onClick={() => signIn(p)}
        aria-busy={busy === p.id}
        data-on={on || undefined}
        aria-label={on ? `${p.label}: connected` : `Sign in with ${p.label}`}
        className={cn(tileClass, "hover:-translate-y-px motion-reduce:hover:translate-y-0")}
        style={{ "--brand": BRAND[p.id] ?? "var(--foreground)" } as React.CSSProperties}
      >
        <svg viewBox="0 0 24 24" className="wl-logo size-5 shrink-0" aria-hidden><path d={p.logo.path} /></svg>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-medium">{p.label}</span>
          <span className="block truncate text-[11.5px] text-muted-foreground">
            {busy === p.id ? (code ? `Enter ${code.userCode}` : "Signing in…") : on ? st.account ?? "Connected" : st.signedIn ? st.account ?? "Signed in" : "Sign in"}
          </span>
        </span>
        {busy === p.id ? <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />
          : on ? <Check className="size-4 shrink-0 text-ok" /> : null}
      </button>,
    );
  }
  const pages: ReactNode[][] = [];
  for (let k = 0; k < tiles.length; k += 4) pages.push(tiles.slice(k, k + 4));
  const turn = (to: number) => {
    if (!embla || to < 0 || to >= pages.length) return;
    embla.scrollTo(to);
    // Keep focus in the grid, on the new page's first tile.
    setTimeout(() => (document.querySelector(`.wl-page[data-page="${to}"] button:not(:disabled)`) as HTMLElement | null)?.focus({ preventScroll: true }), 30);
  };
  // A sideways swipe on a trackpad turns the page too (Embla drags with a pointer, not the wheel):
  // one turn per gesture, once it has gone far enough sideways.
  const swipe = useRef({ dx: 0, at: 0, done: false });
  const onWheel = (e: React.WheelEvent) => {
    if (pages.length < 2 || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    const w = swipe.current, now = performance.now();
    if (now - w.at > 250) { w.dx = 0; w.done = false; }
    w.at = now;
    if (w.done) return;
    w.dx += e.deltaX;
    if (Math.abs(w.dx) > 40) { w.done = true; turn(page + (w.dx > 0 ? 1 : -1)); }
  };
  const pagerArrow = "grid size-6 place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-0";
  // ←/→ turn pages only while focus is in the grid; elsewhere they move between steps.
  const onGridKey = (e: React.KeyboardEvent) => {
    if (pages.length < 2 || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      e.stopPropagation();
      turn(page + (e.key === "ArrowRight" ? 1 : -1));
    }
  };
  return (
    <div className="mt-6 space-y-3">
      <div ref={viewport} className="wl-tiles-grid -mx-3 -mt-2 -mb-5 overflow-hidden px-3 pt-2 pb-5" onKeyDown={onGridKey} onWheel={onWheel} role="group" aria-roledescription="carousel" aria-label="Sign-in providers">
        <div className="-ml-2 flex touch-pan-y">
          {pages.map((items, k) => (
            <div key={k} data-page={k} className="wl-page grid min-w-0 shrink-0 grow-0 basis-full grid-cols-2 grid-rows-2 gap-2 pl-2" inert={k !== page} aria-label={`Page ${k + 1} of ${pages.length}`}>
              {items}
              {Array.from({ length: 4 - items.length }, (_, n) => <div key={`empty${n}`} aria-hidden className="invisible h-[58px]" />)}
            </div>
          ))}
        </div>
      </div>
      {pages.length > 1 && (
        <div className="-mt-1 flex items-center justify-center gap-2">
          <button type="button" onClick={() => turn(page - 1)} disabled={page === 0} aria-label="Previous providers" className={pagerArrow}>
            <ChevronLeft className="size-3.5" />
          </button>
          <div className="flex items-center gap-1" role="tablist" aria-label="Pages">
            {pages.map((_, k) => (
              <button
                key={k} type="button" role="tab" aria-selected={k === page} aria-label={`Page ${k + 1} of ${pages.length}`} onClick={() => turn(k)}
                className="group/dot grid h-5 place-items-center px-0.5 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 rounded-full"
              >
                <span className={cn("block h-1.5 rounded-full transition-all duration-300", k === page ? "w-5 bg-foreground/70" : "w-1.5 bg-foreground/20 group-hover/dot:bg-foreground/40")} />
              </button>
            ))}
          </div>
          <button type="button" onClick={() => turn(page + 1)} disabled={page === pages.length - 1} aria-label="More providers" className={pagerArrow}>
            <ChevronRight className="size-3.5" />
          </button>
        </div>
      )}
      {code && (
        <p className="text-[12px] text-muted-foreground">
          Enter <span className="font-mono text-foreground">{code.userCode}</span> at{" "}
          <a href={code.verificationUrl} target="_blank" rel="noopener" className="text-foreground underline decoration-border underline-offset-2">{new URL(code.verificationUrl).host}</a>
        </p>
      )}
      {failure && <p className="text-[12px] text-destructive">{failure}</p>}
      <div className="flex items-center gap-3 pt-1 text-[11.5px] text-muted-foreground">
        <span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" />
      </div>
      <button
        type="button"
        onClick={onUseKey}
        className="wl-conn group flex w-full items-center gap-2.5 rounded-xl border px-3 py-3 text-left text-[13.5px] font-medium outline-none transition-[transform,border-color] duration-200 hover:-translate-y-px focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
      >
        <KeyRound className="size-[18px] shrink-0 opacity-70 group-hover:opacity-100" />
        <span className="flex-1">Use an API key</span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" />
      </button>
    </div>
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

/** Step 2: a Linux machine inside a browser tab, the AI typing on it: everything runs in the tab. */
function InTab() {
  return (
    <div className="absolute inset-0 flex items-center justify-center p-3.5" aria-hidden>
      <div className="flex h-full w-[78%] flex-col overflow-hidden rounded-lg border bg-background">
        <div className="flex h-5 shrink-0 items-end gap-1 border-b bg-surface px-2">
          <span className="mb-1.5 size-1 rounded-full bg-foreground/20" />
          <span className="mb-1.5 size-1 rounded-full bg-foreground/20" />
          <span className="mb-1.5 size-1 rounded-full bg-foreground/20" />
          <span className="ml-1.5 flex h-3.5 w-16 items-center gap-1 rounded-t-md border border-b-0 bg-background px-1.5">
            <Mark className="size-2" strokeWidth={8} />
            <span className="h-1 flex-1 rounded-full bg-foreground/15" />
          </span>
        </div>
        {/* Inside the tab: a Linux machine, the AI typing on it. */}
        <div className="flex flex-1 flex-col items-center justify-center gap-1.5">
          <div className="flex aspect-[1.6] w-[56%] flex-col justify-center gap-1.5 rounded-md border bg-surface px-2.5">
            <span className="flex items-center gap-1"><span className="text-[8px] leading-none font-medium text-agent">$</span><span className="h-1 w-[58%] rounded-full bg-foreground/20" /></span>
            <span className="h-1 w-[72%] rounded-full bg-foreground/12" />
            <span className="flex items-center gap-1"><span className="h-1 w-[44%] rounded-full bg-agent/60" /><span className="wl-caret h-2 w-[3px] rounded-[1px] bg-agent" /></span>
          </div>
          <span className="h-1 w-[18%] rounded-full bg-foreground/15" />
          <span className="mt-1 text-[10px] font-medium text-muted-foreground">Running in this tab</span>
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
        <Mark className="size-[42%]" strokeWidth={5} />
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
/* Step 4's sign-in tiles: the same glass as step 3's. */
.wl-conn {
  background: color-mix(in oklch, var(--background) 62%, var(--surface));
  border-color: color-mix(in oklch, var(--foreground) 11%, transparent);
  box-shadow: inset 0 1px 0 color-mix(in oklch, var(--foreground) 6%, transparent), 0 6px 14px -10px rgb(0 0 0 / .28);
}
.wl-conn:hover:not(:disabled) { border-color: color-mix(in oklch, var(--brand, var(--foreground)) 30%, transparent); }
/* A sign-in's mark: monochrome, taking its own colour when pointed at (or in use). */
.wl-logo { fill: color-mix(in oklch, var(--foreground) 62%, transparent); transition: fill .35s ease, transform .35s cubic-bezier(.3,1.4,.5,1); }
.wl-conn:hover:not(:disabled) .wl-logo, .wl-conn:focus-visible .wl-logo, .wl-conn[data-on] .wl-logo { fill: var(--brand, var(--foreground)); transform: scale(1.06); }
@media (prefers-reduced-motion: reduce) { .wl-logo { transition: fill .35s ease; } .wl-conn:hover .wl-logo { transform: none; } }
.wl-tick { display: grid; transition: opacity .15s, transform .25s cubic-bezier(.3,1.6,.5,1); }
.wl-tick[data-state="unchecked"] { transform: scale(.4); }
.wl-conn[data-on] {
  border-color: color-mix(in oklch, var(--agent) 50%, transparent);
  box-shadow: inset 0 1px 0 color-mix(in oklch, var(--foreground) 8%, transparent), 0 0 0 2px color-mix(in oklch, var(--agent) 9%, transparent);
}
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
@keyframes wl-draw { 0% { stroke-dashoffset: 1; } 35%, 85% { stroke-dashoffset: 0; opacity: 1; } 100% { stroke-dashoffset: 0; opacity: 0; } }
.wl-dot { transform-box: fill-box; transform-origin: center; animation: wl-dot 4.8s cubic-bezier(.3,.7,.2,1) infinite both; }
@keyframes wl-dot { 0%, 34% { opacity: 0; transform: scale(.3); } 46%, 85% { opacity: 1; transform: none; } 100% { opacity: 0; transform: none; } }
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
  .wl-tile, .wl-tile svg, .wl-tick { transition: none; }
  .wl-in, .wl-caret, .wl-draw, .wl-dot, .wl-fill, .wl-packet, .wl-pick { animation: none; }
  .wl-packet { left: 50%; }
}
`;
