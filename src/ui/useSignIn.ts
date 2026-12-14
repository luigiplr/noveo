// Starting a sign-in from a click (src/ui/oauth), the same everywhere one is offered: Settings'
// tiles, the chat's setup card, a provider's own form.
//
// The pop-up can't be watched: the page is cross-origin isolated (COOP same-origin), so once the
// pop-up goes to the provider its window reads as closed whether it is or not. So when the person
// comes back to this tab (focus, or the tab showing again) and no answer has come within a moment,
// the attempt lets go of the button: it stops spinning and can be clicked again. It keeps
// listening, though, so finishing in a pop-up that is still open signs in anyway; only its errors
// are dropped once it has let go. A new click starts over (the last attempt is aborted).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { OAuthProvider, OAuthStatus } from "./oauth";
import { errorText } from "./staleBuild";

/** How long after coming back an answer still counts as on its way (the callback page answers in well under this). */
const GRACE_MS = 2500;

type Attempt = { id: number; ctl: AbortController; released: boolean };

export function useSignIn(onSignedIn: (p: OAuthProvider, status: OAuthStatus) => void) {
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const attempt = useRef<Attempt | null>(null);
  const seq = useRef(0);
  const done = useRef(onSignedIn);
  useLayoutEffect(() => { done.current = onSignedIn; });

  // Back on this tab with no answer: let go of the button.
  useEffect(() => {
    if (!busy) return;
    let away = false, timer = 0;
    const leave = () => { away = true; clearTimeout(timer); };
    const back = () => {
      if (!away || document.visibilityState !== "visible") return;
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        const a = attempt.current;
        if (!a) return;
        a.released = true;
        setBusy(null);
      }, GRACE_MS);
    };
    const vis = () => (document.visibilityState === "visible" ? back() : leave());
    addEventListener("blur", leave);
    addEventListener("focus", back);
    document.addEventListener("visibilitychange", vis);
    return () => {
      clearTimeout(timer);
      removeEventListener("blur", leave);
      removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", vis);
    };
  }, [busy]);

  /** Call straight from the click: a pop-up sign-in opens its window before any await. */
  function start(p: OAuthProvider, opts: Omit<Parameters<OAuthProvider["start"]>[0] & object, "signal"> = {}) {
    attempt.current?.ctl.abort();
    const a: Attempt = { id: ++seq.current, ctl: new AbortController(), released: false };
    attempt.current = a;
    setFailure(null);
    setBusy(p.id);
    p.start({ ...opts, signal: a.ctl.signal })
      // A late answer still signs in, even after the button let go.
      .then((st) => { if (st.signedIn) done.current(p, st); })
      .catch((e: Error) => { if (e?.name !== "AbortError" && attempt.current === a && !a.released) setFailure(errorText(e)); })
      .finally(() => { if (attempt.current === a) { attempt.current = null; setBusy(null); } });
  }

  function cancel() {
    attempt.current?.ctl.abort();
    attempt.current = null;
    setBusy(null);
  }

  return { busy, failure, start, cancel };
}
