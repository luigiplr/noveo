// The app's PostHog: what people do in Noveo, never what they make, and only once they say yes.
//
// Nothing here loads until someone accepts the banner (UsageConsent.tsx) or sends feedback; the one
// thing counted without asking, a project's first message, is projectCount.ts. Accepted,
// it records sessions and clicks with every word and every input masked, so a replay shows
// where people clicked, what opened and what broke, as boxes and asterisks. The preview, the
// chat, the code editor, the terminal and every secret field are blocked outright: they don't
// reach PostHog even masked. No cookies and no person profile; one random id in local storage
// ties a person's sessions together, and declining removes it. The marketing pages' cookieless
// analytics are separate (PostHogAnalytics.tsx). /privacy says all of this in plain words.
import type { PostHog, PostHogConfig } from "posthog-js";
import { NOVEO_POSTHOG_KEY } from "./posthog.ts";

export type UsageChoice = "accepted" | "declined";

const KEY = "factory.usage";
const listeners = new Set<() => void>();

/** What this browser chose, or null before it was asked. */
export function usageChoice(): UsageChoice | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === "accepted" || v === "declined" ? v : null;
  } catch {
    return null;
  }
}

export function onUsageChoice(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Never part of a recording, even masked: what someone makes, and what unlocks their accounts. */
export const BLOCKED = [
  "iframe", // the preview, and anything else framed
  ".monaco-editor", // code
  ".xterm-host, .xterm", // Linux, fx and the CLI harnesses
  "[data-slot=secret-input]", "input[type=password]", // keys, tokens, passwords
  "[data-ph-block]", // the chat and anything else marked by hand
].join(", ");

/** "/app/<project>" in a URL becomes "/app/:project": which project someone opened isn't ours to know. */
export function scrubUrl(url: string): string {
  return url.replace(/(\/app)\/[^/?#]+/u, "$1/:project").replace(/[?#].*$/u, "");
}

const stars = (text: string) => text.replace(/\S/gu, "*");

/**
 * Noveo's own controls. Their labels ("Publish", "Settings") are Noveo's words, not anyone's work,
 * so recordings keep them readable and clicks on them are counted by name: that's what shows
 * where a flow loses people. Anything inside [data-ph-mask] (a project switcher, a list of sites,
 * a person's name) stays masked and uncounted, and so does any label uiText turns down.
 */
const CONTROL = "button, a[href], [role=button], [role=menuitem], [role=menuitemradio], [role=menuitemcheckbox], [role=tab], [role=switch], [role=checkbox], [role=radio], [role=option], summary, label";

let privateWords: () => string[] = () => [];

/** What the app knows people named (projects, versions…), so no label that contains one is read. */
export function setPrivateWords(get: () => string[]): void {
  privateWords = get;
}

/**
 * A control's label as Noveo wrote it, or null when it might be someone's own: too long, or shaped
 * like an email, path, file name, address or number, or containing a name the app holds.
 */
export function uiText(text: string, words: string[] = []): string | null {
  const t = text.replace(/\s+/gu, " ").trim();
  if (!t || t.length > 40) return null;
  if (/[@/\\:]|\.[a-z0-9]{1,6}\b|\d{3,}|https?|www/iu.test(t)) return null;
  const low = t.toLowerCase();
  if (words.some((w) => w.trim().length >= 2 && low.includes(w.trim().toLowerCase()))) return null;
  return t;
}

/** The Noveo control an element belongs to, unless it's blocked or marked as someone's own. */
function controlOf(el: Element | null | undefined): Element | null {
  if (!el || el.closest(BLOCKED) || el.closest("[data-ph-mask]")) return null;
  return el.closest(CONTROL);
}

/** Replays: a control's own words stay readable; everything else becomes asterisks. */
function maskText(text: string, el?: HTMLElement): string {
  return controlOf(el) && uiText(text, privateWords()) ? text : stars(text);
}

/** Where a click happened, by the dialog's or area's own title when it's Noveo's words. */
function areaOf(el: Element): string {
  const named = el.closest<HTMLElement>("[data-ph-area]")?.dataset.phArea;
  if (named) return named;
  const dialog = el.closest("[role=dialog], [role=alertdialog]");
  if (!dialog) return "app";
  const title = dialog.querySelector("h2, [data-slot=dialog-title], [data-slot=sheet-title]")?.textContent ?? "";
  return uiText(title, privateWords()) ?? "dialog";
}

let clicks: ((e: MouseEvent) => void) | null = null;

/** ui_click: which of Noveo's controls was used, by label, role and area. Nothing else about it. */
function countClicks(ph: PostHog): void {
  if (clicks) return;
  clicks = (e) => {
    const control = controlOf(e.target instanceof Element ? e.target : null);
    if (!control) return;
    const label = uiText(control.getAttribute("aria-label") || control.textContent || "", privateWords());
    if (!label) return;
    ph.capture("ui_click", { label, role: control.getAttribute("role") ?? control.tagName.toLowerCase(), area: areaOf(control) });
  };
  document.addEventListener("click", clicks, { capture: true, passive: true });
}

function stopCountingClicks(): void {
  if (clicks) document.removeEventListener("click", clicks, { capture: true });
  clicks = null;
}

const SHARED: Partial<PostHogConfig> = {
  api_host: "https://us.i.posthog.com",
  ui_host: "https://us.posthog.com",
  defaults: "2025-11-30",
  person_profiles: "never",
  respect_dnt: true,
  disable_surveys: true,
  disable_product_tours: true,
  mask_all_text: true,
  mask_all_element_attributes: true,
  enable_recording_console_log: false,
  save_referrer: false,
  // A page's title is the project's name; its URL names the project. Neither leaves.
  before_send: (event) => {
    if (!event) return event;
    scrubProps(event.properties);
    // A recording's first frame carries the page's address.
    const frames = event.properties.$snapshot_data;
    if (Array.isArray(frames)) {
      for (const f of frames as Array<{ type?: number; data?: { href?: unknown } }>) {
        if (f?.type === 4 && f.data && typeof f.data.href === "string") f.data.href = scrubUrl(f.data.href);
      }
    }
    return event;
  },
};

const URL_KEYS = ["$current_url", "$pathname", "$initial_current_url", "$session_entry_url", "$referrer", "$prev_pageview_pathname", "navigationURL"];

/** Drop page titles (a project's name) and scrub every page address, including Web Vitals' nested ones. */
function scrubProps(p: Record<string, unknown>): void {
  delete p.$title;
  delete p.title;
  for (const k of URL_KEYS) if (typeof p[k] === "string") p[k] = scrubUrl(p[k]);
  for (const [k, v] of Object.entries(p)) {
    if (k.startsWith("$web_vitals_") && v && typeof v === "object") scrubProps(v as Record<string, unknown>);
  }
}

let recording: Promise<PostHog> | null = null;
let feedbackOnly: Promise<PostHog> | null = null;

/** Accepted: sessions and clicks, masked and blocked as above, under one random local id. */
function startRecording(): Promise<PostHog> {
  recording ??= import("posthog-js").then(({ default: posthog }) =>
    posthog.init(NOVEO_POSTHOG_KEY, {
      ...SHARED,
      persistence: "localStorage",
      autocapture: true,
      capture_pageview: "history_change",
      capture_pageleave: true,
      capture_exceptions: true,
      capture_performance: { network_timing: false, web_vitals: true },
      disable_session_recording: false,
      session_recording: {
        maskAllInputs: true,
        maskTextSelector: "*",
        maskTextFn: maskText,
        maskInputFn: stars,
        blockSelector: BLOCKED,
        recordCrossOriginIframes: false,
        recordHeaders: false,
        recordBody: false,
      },
    }, "noveo-app"),
  ).then((ph) => { countClicks(ph); void keepLauncherAway(ph); return ph; });
  return recording;
}

let feedbackOpened = false;

/** With consent the widget loads at startup; its floating launcher stays away until Feedback asks. */
async function keepLauncherAway(ph: PostHog): Promise<void> {
  for (let i = 0; i < 100 && !ph.conversations.isAvailable(); i++) await new Promise((r) => setTimeout(r, 100));
  if (!feedbackOpened && ph.conversations.isVisible()) ph.conversations.hide();
}

/** Not accepted: feedback still works, with nothing kept and nothing else sent. */
function startFeedbackOnly(): Promise<PostHog> {
  feedbackOnly ??= import("posthog-js").then(({ default: posthog }) =>
    posthog.init(NOVEO_POSTHOG_KEY, {
      ...SHARED,
      persistence: "memory",
      cookieless_mode: "always",
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      capture_exceptions: false,
      disable_session_recording: true,
    }, "noveo-feedback"),
  );
  return feedbackOnly;
}

export function setUsageChoice(choice: UsageChoice): void {
  try { localStorage.setItem(KEY, choice); } catch { /* private window: the choice lasts this visit */ }
  if (choice === "accepted") {
    void startRecording().then((ph) => { ph.opt_in_capturing(); ph.startSessionRecording(); countClicks(ph); });
  } else if (recording) {
    // Stop now, and drop the random id so nothing ties the next visit to this one.
    stopCountingClicks();
    void recording.then((ph) => { ph.stopSessionRecording(); ph.opt_out_capturing(); ph.reset(); });
  }
  for (const l of listeners) l();
}

/** At startup: record only if this browser said yes before. */
export function resumeUsage(): void {
  if (usageChoice() === "accepted") void startRecording();
}

/** An event of the app's own, for someone who accepted. */
export function recordEvent(name: string): void {
  if (usageChoice() === "accepted") void startRecording().then((ph) => { ph.capture(name); }, () => { /* offline or blocked */ });
}

/**
 * Open PostHog's support widget. With consent, the ticket links to the session's replay, which
 * is what makes a bug report debuggable; without, it's just the message.
 */
export async function openFeedback(): Promise<boolean> {
  const ph = await (usageChoice() === "accepted" ? startRecording() : startFeedbackOnly());
  const conversations = ph.conversations;
  // The widget's code loads on first use: give it a few seconds.
  for (let i = 0; i < 50 && !conversations.isAvailable(); i++) await new Promise((r) => setTimeout(r, 100));
  if (!conversations.isAvailable()) return false;
  if (!hidesOnClose.has(ph)) {
    hidesOnClose.add(ph);
    // The Feedback button is the way in, so the widget's own floating launcher goes when the panel closes.
    ph.on("eventCaptured", (e: { event?: string; properties?: { state?: string } }) => {
      if (e.event === "$conversations_widget_state_changed" && e.properties?.state === "closed") conversations.hide();
    });
  }
  feedbackOpened = true;
  conversations.setTheme({ colorScheme: document.documentElement.classList.contains("dark") ? "dark" : "light", launcherShadow: "none" });
  conversations.open();
  return true;
}

const hidesOnClose = new WeakSet<PostHog>();
