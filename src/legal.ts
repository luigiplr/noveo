// The Terms of Use and the Privacy Policy (app/terms, app/privacy): their version, and
// whether this browser agreed to it (the welcome's terms step, WelcomeDialog.tsx). Kept in
// localStorage beside the welcome's own flag; nothing about it leaves the browser.

/** Bump with a change people should agree to again. */
export const TERMS_VERSION = "2026-12-13.2";
/** The date both pages show, as written. */
export const TERMS_DATE = "December 13, 2026";

const KEY = "noveo.termsAccepted";

/** Whether this browser agreed to the current version. */
export function termsAccepted(): boolean {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as { version?: string } | null;
    return v?.version === TERMS_VERSION;
  } catch {
    return false;
  }
}

/** Records the agreement (the version and when). */
export function acceptTerms(on = true) {
  try {
    if (on) localStorage.setItem(KEY, JSON.stringify({ version: TERMS_VERSION, at: new Date().toISOString() }));
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode: asked again next time */
  }
}
