// Notifications, for the whole app. `notify()` shows a system notification when the user
// is away (the tab hidden or the window unfocused) and a sonner toast when they are here.
// The system one goes through the Service Worker's showNotification (public/preview-sw.js),
// so it shows while the tab is in the background, and a click focuses the tab and runs its
// action. Without a Service Worker it falls back to `new Notification`.
//
// Permission is never asked on load. askToNotify() offers it in a toast ("Notify me when
// it's done?") at a moment it makes sense: a long turn, a deploy. Only Allow asks the browser.
import { useSyncExternalStore } from "react";
import { toast } from "sonner";

export type NotifyKind = "done" | "question" | "error" | "info";
/** What a click does: open a URL (a deploy), and/or run something in the page. */
export type NotifyAction = { label?: string; url?: string; run?: () => void };
export type NotifyOptions = {
  title: string;
  body?: string;
  /** One of each tag at a time: a newer one replaces it, and repeats within 3 s are dropped. */
  tag?: string;
  kind?: NotifyKind;
  action?: NotifyAction;
  /**
   * When the user is here: "toast" (the default), or "skip" for what the page already shows.
   * `watching` narrows "toast": no toast while it returns true (the deploy dialog is open).
   */
  whenVisible?: "toast" | "skip";
  watching?: () => boolean;
};
export type Asked = "turn" | "deploy";

/** notify()'s own sonner stack (<Toaster id={TOASTER_ID} />), apart from any other Toaster in the app. */
export const TOASTER_ID = "v0id-notify";
const ICON = "/noveo-mark.png";
const BADGE = "/noveo-badge.png";
const SAME_TAG_MS = 3000;
/** At most this many system notifications a minute; the rest are dropped. */
const PER_MINUTE = 6;

// --- the choice, kept in localStorage --------------------------------------------------
type Pref = { asked: "allow" | "dismissed" | null; enabled: boolean };
const KEY = "factory.ui.notify";
function readPref(): Pref {
  try { return { asked: null, enabled: true, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return { asked: null, enabled: true }; }
}
let pref = readPref();
function writePref(p: Partial<Pref>) {
  pref = { ...pref, ...p };
  try { localStorage.setItem(KEY, JSON.stringify(pref)); } catch {}
  emit();
}

const supported = () => typeof window !== "undefined" && "Notification" in window;
export const permission = (): NotificationPermission | "unsupported" => (supported() ? Notification.permission : "unsupported");
/** System notifications are on: the browser allows them and the user hasn't turned them off. */
export const systemOn = () => permission() === "granted" && pref.enabled;

// --- what Settings reads ---------------------------------------------------------------------
type View = { on: boolean; permission: ReturnType<typeof permission> };
let view: View = { on: false, permission: "unsupported" };
const listeners = new Set<() => void>();
function emit() {
  view = { on: systemOn(), permission: permission() };
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
export const useNotify = <T,>(pick: (v: View) => T) => useSyncExternalStore(subscribe, () => pick(view), () => pick(view));

/** The user is not looking at this tab. */
export const away = () => document.visibilityState !== "visible" || !document.hasFocus();
/** A dialog is open: the user is watching what it shows. */
export const dialogOpen = () => !!document.querySelector('[role="dialog"], [role="alertdialog"]');

function openUrl(url: string) {
  window.open(url, "_blank", "noopener");
}

function showToast(o: NotifyOptions) {
  const a = o.action;
  const fn = o.kind === "error" ? toast.error : o.kind === "done" ? toast.success : o.kind === "question" ? toast.warning : toast;
  fn(o.title, {
    id: o.tag ? `v0id:${o.tag}` : undefined,
    toasterId: TOASTER_ID,
    description: o.body,
    duration: o.kind === "question" ? 15_000 : 6000,
    action: a && (a.url || a.run) ? { label: a.label ?? (a.url ? "Open" : "Show"), onClick: () => { if (a.url) openUrl(a.url); a.run?.(); } } : undefined,
  });
}

// --- system notifications ----------------------------------------------------------------
const actions = new Map<string, NotifyAction>();
let sent: number[] = [];
const lastByTag = new Map<string, number>();
let seq = 0;

async function system(o: NotifyOptions): Promise<boolean> {
  const now = Date.now();
  sent = sent.filter((t) => now - t < 60_000);
  if (sent.length >= PER_MINUTE) return true; // rate-limited: dropped
  sent.push(now);
  const id = `n${now}-${++seq}`;
  if (o.action) actions.set(id, o.action);
  if (actions.size > 20) actions.delete(actions.keys().next().value!);
  const options: NotificationOptions & { renotify?: boolean } = {
    body: o.body, icon: ICON, badge: BADGE,
    tag: o.tag ? `v0id:${o.tag}` : undefined, renotify: !!o.tag,
    requireInteraction: o.kind === "question",
    data: { id, url: o.action?.url ?? null },
  };
  try {
    const reg = await navigator.serviceWorker?.getRegistration("/");
    if (reg?.active) {
      await reg.showNotification(o.title, options);
      return true;
    }
  } catch {}
  try {
    const n = new Notification(o.title, options);
    n.onclick = () => { window.focus(); n.close(); clicked(id); };
    return true;
  } catch {
    sent.pop();
    return false;
  }
}

/** A notification was clicked: here, or in the Service Worker, which has focused the tab and opened its URL. */
function clicked(id: string, urlOpened = false) {
  const a = actions.get(id);
  actions.delete(id);
  if (!a) return;
  if (a.url && !urlOpened) openUrl(a.url);
  a.run?.();
}

/**
 * Tells the user something. Away: a system notification if they allowed it, else a toast
 * that waits for them (sonner pauses while the tab is hidden). Here: a toast, unless
 * `whenVisible` is "skip" or they're `watching`.
 */
export async function notify(o: NotifyOptions): Promise<"system" | "toast" | "skipped"> {
  if (o.tag) {
    if (Date.now() - (lastByTag.get(o.tag) ?? 0) < SAME_TAG_MS) return "skipped";
    lastByTag.set(o.tag, Date.now());
  }
  if (away()) {
    if (systemOn() && (await system(o))) return "system";
    showToast(o);
    return "toast";
  }
  if (o.whenVisible === "skip" || o.watching?.()) return "skipped";
  showToast(o);
  return "toast";
}

/** Runs `work` and says how it went when it ends (pass `watching` so a user who watched it end gets nothing). */
export async function notifyAfter<T>(work: Promise<T>, ok: Omit<NotifyOptions, "kind">, failed: (e: unknown) => Omit<NotifyOptions, "kind">): Promise<T> {
  try {
    const v = await work;
    void notify({ ...ok, kind: "done" });
    return v;
  } catch (e) {
    void notify({ ...failed(e), kind: "error" });
    throw e;
  }
}

// --- the agent's own ping (notify_user) --------------------------------------------------
let pingedAt = 0;
/** When the agent last pinged the user itself: that turn's own "done" is then not sent. */
export const agentPingedAt = () => pingedAt;
export function agentPing(message: string, kind: "question" | "done") {
  pingedAt = Date.now();
  return notify({ title: kind === "question" ? "fx needs you" : "Done", body: message, kind, tag: "turn" });
}

// --- asking for permission ---------------------------------------------------------------
let prompting = false;
/** Offers notifications in a toast, once: only if the browser would ask and the user hasn't answered. */
export function askToNotify(_why: Asked) {
  if (!supported() || Notification.permission !== "default" || pref.asked || prompting) return;
  prompting = true;
  toast("Notify me when it's done?", {
    description: "So you can switch tabs while the agent works. Your browser will ask to allow notifications next.",
    id: "v0id:ask",
    toasterId: TOASTER_ID,
    duration: Infinity,
    action: { label: "Allow", onClick: () => void answerPrompt(true) },
    cancel: { label: "Not now", onClick: () => void answerPrompt(false) },
  });
}
export async function answerPrompt(allow: boolean) {
  prompting = false;
  toast.dismiss("v0id:ask");
  if (!allow) return writePref({ asked: "dismissed" });
  const p = await Notification.requestPermission().catch(() => "denied" as const);
  writePref({ asked: "allow", enabled: p === "granted" });
}
/** Settings' switch. Turning it on asks the browser if it hasn't been asked. */
export async function setEnabled(on: boolean) {
  if (on && supported() && Notification.permission === "default") {
    const p = await Notification.requestPermission().catch(() => "denied" as const);
    return writePref({ asked: "allow", enabled: p === "granted" });
  }
  writePref({ enabled: on });
}

// --- wiring ----------------------------------------------------------------------------------
if (typeof window !== "undefined") {
  emit();
  // The permission can change in the browser's site settings meanwhile.
  document.addEventListener("visibilitychange", () => emit());
  navigator.serviceWorker?.addEventListener("message", (e) => {
    if (e.data?.type === "notification-click") clicked(String(e.data.id), !!e.data.urlOpened);
  });
  if (import.meta.env?.DEV) {
    /** Dev only: `v0idNotify({ title, body, kind, tag, action })` or `v0idNotify("Hi")`; `v0idNotify.ask()`. */
    Object.assign(window, {
      v0idNotify: Object.assign((o: NotifyOptions | string) => notify(typeof o === "string" ? { title: o } : o), {
        ask: () => { pref.asked = null; askToNotify("turn"); },
        get state() { return { ...view, pref }; },
      }),
    });
  }
}
