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
import { registerSlashCommand } from "./chat/commands";

export const INTRO_SEEN = "v0id.introSeen";
const KV_SEEN = "intro.seen";

/** checking: a first visit is confirming with kv; open; leaving: fading into the app. */
export type WelcomePhase = "checking" | "open" | "leaving" | "closed";

const html = document.documentElement;
const forced = new URLSearchParams(location.search).get("intro") === "1";
let phase: WelcomePhase = html.dataset.intro === "on" ? (forced ? "open" : "checking") : "closed";
const listeners = new Set<() => void>();
const set = (p: WelcomePhase) => { phase = p; for (const l of listeners) l(); };

const load = () => import("./WelcomeDialog");
const WelcomeDialog = lazy(load);
if (phase !== "closed") void load();

// localStorage was cleared but the kv store remembers: skip it after all.
if (phase === "checking") {
  kv.get(KV_SEEN)
    .then((seen) => {
      if (phase !== "checking") return;
      if (!seen) return set("open");
      try { localStorage.setItem(INTRO_SEEN, "1"); } catch {}
      delete html.dataset.intro;
      set("closed");
    })
    .catch(() => phase === "checking" && set("open"));
}

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Opens the welcome (the "?" button, /about, window.v0idWelcome.open()). */
export function openWelcome() {
  if (phase === "open") return;
  void load();
  set("open");
}

/** Marks it seen, then fades the welcome out and the app in; `then` runs once the app shows. */
export function closeWelcome(then?: () => void) {
  if (phase !== "open" && phase !== "checking") return;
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
  if (p === "closed" || p === "checking") return null;
  return (
    <Suspense fallback={null}>
      <WelcomeDialog phase={p} onOpenSettings={onOpenSettings} />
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
