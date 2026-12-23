// Opening an invite link (/join): the welcome, cut down to the invite. It joins at once and
// quietly (nobody sees you yet) while it asks your name and, the first time, for the terms;
// then you're announced and it fades into the session. Linux keeps starting underneath all the
// while. The picture is the welcome's own scene: the app in points with everyone here as a comet
// in their colour, then the terms' page, then the mark taking a stream as you join.
// Mounted by Welcome.tsx's <Invite>, loaded only for an invite.
import { useEffect, useRef, useState } from "react";
import ArrowLeft from "lucide-react/icons/arrow-left";
import ArrowRight from "lucide-react/icons/arrow-right";
import Check from "lucide-react/icons/check";
import { Dialog as DialogPrimitive } from "radix-ui";
import { Button } from "@/components/ui/button";
import { Input, NO_AUTOFILL } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { acceptTerms, termsAccepted } from "@/legal";
import { useFactory } from "@/ui/factory";
import { useTheme } from "@/ui/theme";
import { cn } from "@/ui/utils";
import { announce, cancelJoin, join, setName, takeJoinLink, useCollab } from "@/collab/session";
import { colorFor, savedName } from "@/collab/identity";
import { Agree } from "../WelcomeDialog";
import { Mark } from "../Mark";
import { Wordmark } from "../Wordmark";
import { endInvite } from "../Welcome";
import { Avatar } from "./People";
import { WELCOME_CSS } from "../welcomeCss";
import type { WelcomeScene } from "../welcomeScene";

type Step = "name" | "terms" | "joining";
/** The scene's steps (welcomeScene.ts): 5 the invite, 3 the terms' page, 4 the mark. */
const SCENE: Record<Step, number> = { name: 5, terms: 3, joining: 4 };

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

export default function InviteWelcome() {
  const [code] = useState(() => takeJoinLink());
  // Asked once each: a name, and the terms the first time. Both known: straight to joining.
  const [steps] = useState<Step[]>(() => [...(savedName() ? [] : ["name" as const]), ...(termsAccepted() ? [] : ["terms" as const]), "joining"]);
  const [i, setI] = useState(0);
  const step = steps[i]!;
  const asked = steps.length - 1;
  const [name, setNameDraft] = useState("");
  const [agreed, setAgreed] = useState(termsAccepted);
  const [leaving, setLeaving] = useState(false);

  const phase = useCollab((s) => s.phase);
  const error = useCollab((s) => s.error);
  const me = useCollab((s) => s.me);
  const owner = useCollab((s) => s.owner?.name ?? s.peers.find((p) => p.owner)?.name ?? null);
  const project = useCollab((s) => s.project);
  // Filtered out here, not in the selector: a new array every read would render forever.
  const others = useCollab((s) => s.peers).filter((p) => !p.self);
  const sharesAi = useCollab((s) => !!s.ownerAi?.sharing);
  const linuxReady = useFactory((s) => s.linuxReady);

  // Join now, quietly: the project comes in while you read.
  const started = useRef(false);
  useEffect(() => {
    if (!code || started.current) return;
    started.current = true;
    void join(code, { quiet: true });
  }, [code]);

  // Once you're past the questions, the others see you (as soon as there is a session to see).
  const ready = step === "joining";
  useEffect(() => { if (ready) announce(); }, [ready, me, phase]);

  // In and announced: the mark takes its stream, then the session shows.
  useEffect(() => {
    if (!ready || phase !== "live" || leaving) return;
    scene.current?.connect();
    const t = setTimeout(() => { setLeaving(true); endInvite(); }, reduced() ? 0 : 1300);
    return () => clearTimeout(t);
  }, [ready, phase, leaving]);

  const failed = phase === "idle" && !!error;
  const notNow = () => { setLeaving(true); void cancelJoin().finally(() => endInvite()); };
  const retry = () => { if (code) void join(code, { quiet: true }); };
  const next = () => {
    if (step === "name") { if (!name.trim()) return; setName(name); }
    if (step === "terms" && !agreed) return;
    setI((n) => Math.min(n + 1, steps.length - 1));
  };

  // --- the scene -------------------------------------------------------------------------
  const stage = useRef<HTMLDivElement>(null);
  const scene = useRef<WelcomeScene | null>(null);
  const [gl, setGl] = useState<"loading" | "on" | "off">("loading");
  const { resolved } = useTheme();
  useEffect(() => {
    let gone = false;
    void import("../welcomeScene")
      .then(({ createWelcomeScene }) => {
        if (gone || !stage.current) return;
        scene.current = createWelcomeScene(stage.current, { reduced: reduced(), providers: [], start: SCENE[steps[0]!] });
        setGl("on");
      })
      .catch((e) => { console.warn("[collab] the invite has no WebGL", e); if (!gone) setGl("off"); });
    return () => { gone = true; scene.current?.dispose(); scene.current = null; };
  }, [steps]);
  useEffect(() => { scene.current?.setStep(SCENE[step]); }, [step, gl]);
  useEffect(() => { scene.current?.setAccepted(agreed); }, [agreed, gl]);
  useEffect(() => {
    if (!scene.current) return;
    const css = getComputedStyle(document.documentElement);
    scene.current.setColors(css.getPropertyValue("--foreground").trim(), css.getPropertyValue("--agent").trim(), resolved === "dark");
  }, [resolved, gl]);
  // Everyone here as a comet; you join them as you type your name.
  const typed = name.trim();
  const colors = [...others.map((p) => p.color), ...(typed ? [colorFor(typed)] : [])].slice(0, 4);
  const colorKey = colors.join();
  useEffect(() => { scene.current?.setPeople(colorKey ? colorKey.split(",") : []); }, [colorKey, gl]);

  if (!code) return null;

  const names = others.map((p) => p.name);
  const title =
    step === "name" ? (owner && project ? `${owner} invited you to ${project}.` : owner ? `${owner} invited you.` : "You're invited to a live session.")
    : step === "terms" ? "Before you join."
    : failed ? "This session isn't open right now."
    : `Joining ${owner ?? "the session"}.`;
  const body =
    step === "name" ? `Work on it together, live${names.length ? `, with ${list(names)}` : ""}. It all runs in this tab, with no sign-up.`
    : step === "terms" ? `You'll work on ${owner ? `${owner}'s` : "their"} project${sharesAi ? ` with ${owner ? `${owner}'s` : "their"} AI` : ""}. What you build and deploy is your responsibility, and Noveo comes with no warranty.`
    : failed ? `${error} Ask ${owner ?? "whoever sent the link"} for a new one.`
    : "The first start takes a moment. Linux has been starting since you opened the link, so most of the wait is behind you.";

  return (
    <DialogPrimitive.Root open onOpenChange={() => {}}>
      <DialogPrimitive.Portal>
        <style>{WELCOME_CSS}</style>
        <DialogPrimitive.Content
          aria-describedby="invite-body"
          onEscapeKeyDown={(e) => e.preventDefault()}
          data-leaving={leaving || undefined}
          className="wl-root fixed inset-0 z-[60] flex flex-col overflow-y-auto bg-background text-foreground outline-none"
        >
          <div aria-hidden className="wl-ground pointer-events-none absolute inset-0" />
          <header className="relative flex h-14 shrink-0 items-center px-5 sm:px-8">
            <div className="flex items-center gap-2">
              <Mark className="size-5" color />
              <Wordmark className="text-ui font-medium tracking-tight" />
            </div>
          </header>

          <main className="relative mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-center px-6 pt-2 pb-10">
            <div ref={stage} aria-hidden className={cn("wl-art relative w-full overflow-hidden rounded-xl border bg-surface", step === "name" ? "mb-9 aspect-[16/10]" : "mb-7 aspect-[2/1]")}>
              {gl === "off" && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="flex">{others.slice(0, 4).map((p, n) => <Avatar key={p.id} name={p.name} color={p.color} size={40} className={cn(n > 0 && "-ml-2")} />)}</div>
                </div>
              )}
            </div>

            <div key={step + String(failed)} className="wl-step wl-from-right">
              {step !== "joining" && asked > 1 && (
                <p className="mb-2.5 font-mono text-2xs tracking-wide text-muted-foreground tabular-nums">{i + 1} / {asked}</p>
              )}
              <DialogPrimitive.Title className="text-[26px] leading-[1.15] font-semibold tracking-[-0.02em] text-balance sm:text-[28px]">{title}</DialogPrimitive.Title>
              <DialogPrimitive.Description id="invite-body" className="mt-3 text-title leading-relaxed text-pretty text-muted-foreground">{body}</DialogPrimitive.Description>
              {step === "name" && sharesAi && <p className="mt-2.5 text-xs text-muted-foreground/80">{owner ?? "They"} {owner ? "is" : "are"} sharing their AI, so you don't need your own.</p>}

              {step === "name" && (
                <form className="mt-6 flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); next(); }}>
                  <label htmlFor="invite-name" className="text-ui font-medium">Your name</label>
                  <div className="flex items-center gap-2.5">
                    <Avatar name={typed || "?"} color={typed ? colorFor(typed) : "var(--muted)"} size={36} className="shadow-none transition-[background] duration-300" />
                    <Input {...NO_AUTOFILL} id="invite-name" autoFocus value={name} maxLength={40} onChange={(e) => setNameDraft(e.target.value)} placeholder={names.length ? `What ${list(names)} see` : "What others see"} className="h-10 flex-1 text-sm" />
                  </div>
                </form>
              )}
              {step === "terms" && <Agree agreed={agreed} onChange={(on, human) => { acceptTerms(on, human); setAgreed(on); }} />}
              {step === "joining" && !failed && <Progress linuxReady={linuxReady} />}
            </div>

            <div className={cn("flex items-center gap-3", step === "name" ? "mt-10" : "mt-7")}>
              {step !== "joining" && asked > 1 && (
                <div className="flex items-center gap-1.5" aria-hidden>
                  {steps.slice(0, asked).map((s, n) => <span key={s} className={cn("block h-1.5 rounded-full transition-all duration-300 motion-reduce:transition-none", n === i ? "w-6 bg-foreground" : "w-1.5 bg-foreground/20")} />)}
                </div>
              )}
              {(step === "name" || (step === "joining" && !failed)) && (
                <Button variant="quiet" size="inline" className="text-ui" onClick={notNow} disabled={leaving}>{step === "name" ? "Not now" : "Cancel"}</Button>
              )}
              <div className="ml-auto flex items-center gap-2">
                {i > 0 && step !== "joining" && (
                  <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-foreground" onClick={() => setI(i - 1)} aria-label="Back"><ArrowLeft /></Button>
                )}
                {step === "name" && (
                  <Button className="h-10 px-5" onClick={next} disabled={!typed}>{steps[i + 1] === "joining" ? `Join ${owner ?? ""}`.trim() : <>Next <ArrowRight /></>}</Button>
                )}
                {step === "terms" && (
                  <Button className="h-10 px-5 disabled:border disabled:border-border disabled:bg-transparent disabled:text-muted-foreground disabled:opacity-100" onClick={next} disabled={!agreed}>
                    {`Join ${owner ?? ""}`.trim()}
                  </Button>
                )}
                {failed && (
                  <>
                    <Button variant="outline" className="h-10 px-4" onClick={retry}>Try again</Button>
                    <Button className="h-10 px-5" onClick={() => { setLeaving(true); endInvite(); }}>Start your own</Button>
                  </>
                )}
              </div>
            </div>
          </main>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Where joining has got to: the same three steps the Join dialog shows, and Linux. */
function Progress({ linuxReady }: { linuxReady: boolean }) {
  const join = useCollab((s) => s.join);
  const phase = useCollab((s) => s.phase);
  const owner = useCollab((s) => s.owner?.name);
  const relayed = useCollab((s) => s.relayed);
  const live = phase === "live";
  const connected = live || (!!join?.link && join.link !== "connecting");
  const found = live || !!join?.found;
  const copied = join?.copied;
  const rows: Array<[boolean, boolean, string, string?]> = [
    [connected, !connected, connected ? "Connected" : "Looking for the session", connected ? (relayed ? "through a relay, encrypted" : "encrypted") : undefined],
    [found, connected && !found, found ? `Found ${owner ?? "the"} project` : "Waiting for the project"],
    [linuxReady, !linuxReady, linuxReady ? "Linux is running" : "Starting Linux in this tab"],
    [live, found && linuxReady && !live, "Copying the project", copied && !live ? `${copied[0]} of ${copied[1]} files` : undefined],
  ];
  return (
    <ul className="mt-6 flex flex-col gap-3" aria-live="polite">
      {rows.map(([done, active, label, detail]) => (
        <li key={label} className={cn("flex items-center gap-2.5 text-ui", !done && !active && "text-muted-foreground")}>
          {done ? <Check className="size-4 shrink-0 text-ok" /> : active ? <Spinner className="size-4 text-agent" /> : <span className="mx-[3px] size-2.5 shrink-0 rounded-full border-2" />}
          <span className="flex min-w-0 flex-1 items-center justify-between gap-2">{label}{detail && <span className="text-xs text-muted-foreground">{detail}</span>}</span>
        </li>
      ))}
    </ul>
  );
}
