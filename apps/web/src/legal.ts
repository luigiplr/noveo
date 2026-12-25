// The Terms of Use and the Privacy Policy (app/terms, app/privacy): their version, and
// whether this browser agreed to it (the welcome's terms step, WelcomeDialog.tsx). Kept in
// localStorage beside the welcome's own flag. Agreeing also starts this browser's anonymous
// account (src/account/session.ts ensureGuest), as the Privacy Policy says.

/** Bump with a change people should agree to again. */
const TERMS_VERSION = "2026-12-16.2";
/** The date the Terms show, as written. */
export const TERMS_DATE = "December 16, 2026";
/** The Privacy Policy's own, when it changed since. */
export const PRIVACY_DATE = "December 24, 2026";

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

/** Records the agreement (the version and when). `human`: the terms step's Turnstile token, for the account it starts. */
export function acceptTerms(on = true, human?: string) {
  try {
    if (on) localStorage.setItem(KEY, JSON.stringify({ version: TERMS_VERSION, at: new Date().toISOString() }));
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode: asked again next time */
  }
  // Imported here, not at the top: the account module reads termsAccepted from this one.
  if (on) void import("@/account/session").then((m) => m.ensureGuest(human));
}
