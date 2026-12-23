// What a test didn't look for but must not happen: an uncaught error or rejection in a page
// (the app's or the preview's), a console error, a 5xx from the app's origin, the dev build's
// error overlay, or a compile error in next dev's log. Every page openApp() makes is watched;
// the auto fixture in fixtures.ts fails a test that saw any of them. A test that expects one
// says so with allowIssue().
import type { Page } from "@playwright/test";

export type Issue = { page: string; kind: string; text: string };
const seen: Issue[] = [];
let allowed: RegExp[] = [];

// Noise that says nothing about the app: the Relay probe on loopback when no companion is
// installed, a request cut off by a navigation, the browser's own resource-load lines for
// those (their cause, not the line, is what a test should check).
const ALWAYS: RegExp[] = [
  /net::ERR_ABORTED/,
  /127\.0\.0\.1:\d+|localhost:\d+\/(relay|pair|health)/,
  /Failed to load resource: net::ERR_CONNECTION_REFUSED/,
  // next dev's own upgrade check asks npm for advisories, which npm doesn't let a browser read.
  /registry\.npmjs\.org\/-\/npm\/v1\/security\/advisories\//,
];

const label = (page: Page) => { try { return new URL(page.url()).pathname || "page"; } catch { return "page"; } };
function add(page: Page, kind: string, text: string) {
  if (ALWAYS.some((r) => r.test(text))) return;
  seen.push({ page: label(page), kind, text: text.slice(0, 500) });
}

/** Watches `page` (and every frame in it) for issues. */
export function watch(page: Page) {
  const origin = () => { try { return new URL(page.url()).origin; } catch { return ""; } };
  page.on("pageerror", (e) => add(page, "uncaught", `${e.name}: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    // A failed load names no URL in its text: its location does.
    const at = m.location().url;
    add(page, "console.error", m.text().startsWith("Failed to load resource") && at ? `${m.text()} ${at}` : m.text());
  });
  page.on("crash", () => add(page, "crash", "the page crashed"));
  page.on("response", async (r) => {
    if (r.status() < 500 || !r.url().startsWith(origin())) return;
    // The body says why (the preview bridge's "down" page carries the error).
    const body = await r.text().then((t) => t.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200), () => "");
    add(page, `HTTP ${r.status()}`, `${r.request().method()} ${r.url()}${body ? ` (${body})` : ""}`);
  });
}

/** Lets the running test see issues matching `pattern` (cleared after it). */
export const allowIssue = (pattern: RegExp) => { allowed.push(pattern); };

/** Where the record stands now, to pass to issuesSince() after the test. */
export const mark = () => seen.length;

/** Issues since `from`, minus the allowed ones; clears the test's allowances. */
export function issuesSince(from: number): Issue[] {
  const out = seen.slice(from).filter((i) => !allowed.some((r) => r.test(i.text)));
  allowed = [];
  return out;
}

// What the dev build draws over the page when something throws (Vite's overlay and the app's
// own dev error dialog), and what next dev logs when a module fails.
export const OVERLAY = /Unhandled Script Error|UNHANDLED PROMISE REJECTION|Unhandled Runtime Error/;
export const NEXT_ERRORS = /⨯|Failed to compile|Module not found|Error: |Unhandled Rejection/;
