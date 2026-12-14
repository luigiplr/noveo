// Starting a sign-in from a click (src/ui/oauth), the same everywhere one is offered: Settings'
// tiles, the chat's setup card, a provider's own form. The pop-up handling (spinning, Cancel,
// letting go when the pop-up is closed unfinished) is usePopupTask's, shared with every pop-up flow.
import type { OAuthProvider, OAuthStatus } from "./oauth";
import { useLatest, usePopupTask } from "./usePopupTask";

export function useSignIn(onSignedIn: (p: OAuthProvider, status: OAuthStatus) => void) {
  const task = usePopupTask();
  const done = useLatest(onSignedIn);

  /** Call straight from the click: a pop-up sign-in opens its window before any await. */
  function start(p: OAuthProvider, opts: Omit<Parameters<OAuthProvider["start"]>[0] & object, "signal"> = {}) {
    task.run(p.id, (signal) => p.start({ ...opts, signal }), (st) => { if (st.signedIn) done.current(p, st); });
  }

  return { busy: task.busy, failure: task.failure, start, cancel: task.cancel };
}
