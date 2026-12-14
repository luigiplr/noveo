// Sign in with Vercel (./vercel.ts): fx's device flow, with the window opened inside the click.
// Loaded on the first sign-in, not with the page.
import { abortError, messageOf, onSignInWindowLeft, openSignInWindow } from "./core";
import { client, SCOPE, store } from "./vercel";
import type { OAuthProvider } from "./types";

export const start: OAuthProvider["start"] = async ({ signal, onDeviceCode } = {}) => {
  // Inside the click, before any await, or the browser blocks the window.
  const w = openSignInWindow();
  // Closing the window (or leaving it) cancels, as in every popup sign-in (core.ts).
  const left = new AbortController();
  const stopWatching = onSignInWindowLeft(() => left.abort(abortError()));
  try {
    const { tokens, claims } = await client.device(SCOPE, {
      signal: signal ? AbortSignal.any([signal, left.signal]) : left.signal,
      onDeviceCode: (code) => {
        onDeviceCode?.(code);
        if (w && !w.closed) w.location.href = code.verificationUrl;
      },
    });
    const who = (claims?.email ?? claims?.preferred_username ?? claims?.name) as string | undefined;
    await store.save({ ...tokens, account: who ?? "Vercel", detail: "AI Gateway" });
    try { w?.close(); } catch {}
    return store.status();
  } catch (e) {
    try { w?.close(); } catch {}
    if ((e as Error)?.name === "AbortError") throw e;
    if (signal?.aborted || left.signal.aborted) throw abortError();
    throw new Error(messageOf(e), { cause: e });
  } finally {
    stopWatching();
  }
};
