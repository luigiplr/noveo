// The first-visit welcome: whether it shows, the "?" that reopens it, and the lazy mount.
// The full-screen welcome itself is WelcomeDialog.tsx, loaded only when it opens, so a
// returning visitor's first chunk carries none of it.
//
// app/layout.tsx decides before first paint: it sets <html data-intro="on"> (which hides
// #root) for a first visit, for ?intro=1, and never for ?intro=0 or an automated browser
// (the smoke and ui scripts). Seen is kept in localStorage, for that first-paint check, and
// in the kv store.
import type { SettingsPage } from "./SettingsDialog";
import { lazy, Suspense, useSyncExternalStore } from "react";
import { CircleHelp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { kv } from "@/ui/kv";
import { codeInHash } from "@/collab/code";
import { registerSlashCommand } from "./chat/commands";

export const INTRO_SEEN = "v0id.introSeen";
const KV_SEEN = "intro.seen";

/** checking: a first visit is confirming with kv; open; leaving: fading into the app. */
export type WelcomePhase = "checking" | "open" | "leaving" | "closed";

const html = document.documentElement;
const forced = new URLSearchParams(location.search).get("intro") === "1";
let phase: WelcomePhase = html.dataset.intro === "on" ? (forced ? "open" : "checking") : "closed";
/** The welcome opened on its own for a new visitor (not the "?" later): it also picks the first project. */
let firstVisit = phase !== "closed";
export const isFirstVisit = () => firstVisit;
const listeners = new Set<() => void>();
/** An invite link opens InviteWelcome instead of the tour, which waits until the invite is done. */
let invited = codeInHash(location.hash) !== null;

// The step the tour is on lives in the address (#welcome-<step>, WelcomeDialog.tsx), so a reload
// comes back to it: on a first visit it is open anyway, and a tour reopened later opens again.
const STEP_HASH = /^#welcome(?:-([a-z]+))?$/;
/** The step id in the address, if the tour put one there. */
export const welcomeStepInHash = () => STEP_HASH.exec(location.hash)?.[1] ?? null;
/** Writes the step to the address (no history entry), or takes it out (null). */
export function setWelcomeHash(step: string | null) {
  const want = step ? `#welcome-${step}` : "";
  if (step === null && !STEP_HASH.test(location.hash)) return;
  if (location.hash === want) return;
  try { history.replaceState(history.state, "", location.pathname + location.search + want); } catch {}
}
if (phase === "closed" && !invited && STEP_HASH.test(location.hash)) {
  phase = "open";
  firstVisit = false;
}
const set = (p: WelcomePhase) => { phase = p; for (const l of listeners) l(); };

const load = () => import("./WelcomeDialog");
const InviteWelcome = lazy(() => import("./collab/InviteWelcome"));
const WelcomeDialog = lazy(load);
if (phase !== "closed") void load();

// localStorage was cleared but the kv store remembers: skip it after all.
if (phase === "checking") {
  kv.get(KV_SEEN)
    .then((seen) => {
      if (phase !== "checking") return;
      if (!seen) return set("open");
      firstVisit = false;
      try { localStorage.setItem(INTRO_SEEN, "1"); } catch {}
      if (!invited) delete html.dataset.intro; // the invite keeps the app covered until it's done
      set("closed");
    })
    .catch(() => phase === "checking" && set("open"));
}

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Opens the welcome (the "?" button, /about, window.v0idWelcome.open()). */
export function openWelcome() {
  if (phase === "open") return;
  if (phase === "closed") firstVisit = false;
  void load();
  set("open");
}

/** Marks it seen, then fades the welcome out and the app in; `then` runs once the app shows. */
export function closeWelcome(then?: () => void) {
  if (phase !== "open" && phase !== "checking") return;
  setWelcomeHash(null);
  try { localStorage.setItem(INTRO_SEEN, "1"); } catch {}
  void kv.set(KV_SEEN, Date.now()).catch(() => {});
  const ms = reduced() ? 0 : 560;
  html.dataset.intro = "leaving";
  set("leaving");
  setTimeout(() => {
    if (phase !== "leaving") return;
    delete html.dataset.intro;
    set("closed");
    then?.();
  }, ms);
}

/** The invite is done (joined, or turned down): the app fades in, and the tour counts as seen. */
export function endInvite(then?: () => void) {
  // The tour stays away until the fade is over, so it never shows on the way out.
  const done = () => { invited = false; for (const l of listeners) l(); then?.(); };
  if (phase === "open" || phase === "checking") return closeWelcome(done);
  const ms = reduced() ? 0 : 560;
  html.dataset.intro = "leaving";
  setTimeout(() => {
    if (html.dataset.intro === "leaving") delete html.dataset.intro;
    done();
  }, ms);
}

/** Once the welcome covers the screen, hide the app under it (so the exit fades it back in). */
export function coverApp() {
  if (phase === "open") html.dataset.intro = "on";
}

export function useWelcomePhase() {
  return useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => phase);
}

registerSlashCommand({ id: "about", description: "What Noveo is, in three steps", icon: CircleHelp, run: () => openWelcome() });
Object.assign(window, { v0idWelcome: { open: openWelcome, close: () => closeWelcome() } });

// Development only: ⌘⇧U (Ctrl+Shift+U elsewhere) forgets the welcome was seen and shows it
// again. Capture phase, so the composer, Monaco and the terminals never see it.
if (import.meta.env.DEV) {
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  window.addEventListener("keydown", (e) => {
    if (e.code !== "KeyU" || !e.shiftKey || e.altKey || (mac ? !e.metaKey || e.ctrlKey : !e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    e.stopPropagation();
    try { localStorage.removeItem(INTRO_SEEN); } catch {}
    void kv.del(KV_SEEN).catch(() => {});
    openWelcome();
  }, true);
}

/** Mounted once in App. The app keeps running (and Linux keeps booting) underneath. */
/** onOpenSettings("providers"): Settings on the Model page with the provider list open (keys, self-hosted). */
export function Welcome({ onOpenSettings }: { onOpenSettings: (page?: SettingsPage) => void }) {
  const p = useWelcomePhase();
  if (invited || p === "closed" || p === "checking") return null;
  return (
    <Suspense fallback={null}>
      <WelcomeDialog phase={p} onOpenSettings={onOpenSettings} />
    </Suspense>
  );
}

/** An invite link's welcome (collab/InviteWelcome.tsx), in place of the tour. Mounted once in App. */
export function Invite() {
  useWelcomePhase(); // renders again when the invite ends
  if (!invited) return null;
  return (
    <Suspense fallback={null}>
      <InviteWelcome />
    </Suspense>
  );
}

/** The top bar's "?". */
export function AboutButton() {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" className="size-8 text-muted-foreground hover:text-foreground" onClick={openWelcome} aria-label="About Noveo">
          <CircleHelp className="size-4" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>About Noveo</TooltipContent>
    </Tooltip>
  );
}
