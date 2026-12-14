// A button that starts something in a pop-up (a sign-in, GitHub's app pages, a provider's consent),
// the same everywhere: it spins while the pop-up is out, Cancel stops it, and it never stays stuck.
//
// The pop-up can't be watched: the page is cross-origin isolated (COOP same-origin), so once the
// pop-up goes to the provider its window reads as closed whether it is or not. So when the person
// is back on this tab (focus, the tab showing again, or a click here: closing a pop-up can hand
// focus to another browser window) and no answer has come within a moment, the task lets go of the
// button: it stops spinning and can be clicked again. It keeps listening, though, so finishing in a
// pop-up that is still open still lands; only its errors are dropped once it has let go. A new run
// starts over (the last one is aborted). useSignIn (src/ui/useSignIn.ts) is this for OAuth providers.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { errorText } from "./staleBuild";

/** How long after coming back an answer still counts as on its way (a callback page answers in well under this). */
const GRACE_MS = 2500;

type Attempt = { ctl: AbortController; released: boolean; stay: boolean };

export function usePopupTask() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const attempt = useRef<Attempt | null>(null);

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
        if (!a || a.stay) return;
        a.released = true;
        setBusy(null);
      }, GRACE_MS);
    };
    // A click here means they're back even if this window never lost focus to the pop-up.
    const click = () => { away = true; back(); };
    const vis = () => (document.visibilityState === "visible" ? back() : leave());
    addEventListener("blur", leave);
    addEventListener("focus", back);
    document.addEventListener("pointerdown", click, true);
    document.addEventListener("visibilitychange", vis);
    return () => {
      clearTimeout(timer);
      removeEventListener("blur", leave);
      removeEventListener("focus", back);
      document.removeEventListener("pointerdown", click, true);
      document.removeEventListener("visibilitychange", vis);
    };
  }, [busy]);

  /**
   * Call straight from the click: a pop-up has to open before any await. `key` says which button
   * spins. `stay`: a flow that shows something here to go back and forth for (a device code) keeps
   * spinning until it ends or is cancelled.
   */
  function run<T>(key: string, task: (signal: AbortSignal) => Promise<T>, onDone?: (value: T) => void, opts: { stay?: boolean } = {}) {
    attempt.current?.ctl.abort();
    const a: Attempt = { ctl: new AbortController(), released: false, stay: !!opts.stay };
    attempt.current = a;
    setError(null);
    setBusy(key);
    task(a.ctl.signal)
      // A late answer still lands, even after the button let go.
      .then((v) => onDone?.(v))
      .catch((e: Error) => { if (e?.name !== "AbortError" && attempt.current === a && !a.released) setError(e instanceof Error ? e : new Error(String(e))); })
      .finally(() => { if (attempt.current === a) { attempt.current = null; setBusy(null); } });
  }

  function cancel() {
    attempt.current?.ctl.abort();
    attempt.current = null;
    setBusy(null);
  }

  /** Forget a shown error (the surface changed under it). */
  const clear = () => setError(null);

  /** `error` as it was thrown (some carry a hint); `failure` as words to show. */
  return { busy, error, failure: error ? errorText(error) : null, run, cancel, clear };
}

/** Keeps a callback's latest version for a task that finishes after a render. */
export function useLatest<T>(value: T) {
  const ref = useRef(value);
  useLayoutEffect(() => { ref.current = value; });
  return ref;
}
