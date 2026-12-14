// Rests the dev server while nobody can see or use it, so a background tab stops spending CPU
// (Chrome otherwise offers to "fix" the tab). After the page has been hidden for a minute with
// nothing using Linux, the dev server's processes are paused (linux.freezeDev); they resume the
// moment the page shows again or anything talks to the guest. Never while the agent or fx is on
// a turn, a pane is popped out into a window of its own, or a shared session is live.
import * as linux from "@/linux";
import { getState } from "./factory";
import { anyPopped } from "./popout";

const GRACE_MS = 60_000;
let timer: ReturnType<typeof setTimeout> | undefined;

async function mayRest() {
  const s = getState();
  if (!s.linuxReady || s.busy || s.fxTurn || anyPopped()) return false;
  // Loaded only now: the session code stays out of the way until something needs it.
  const { live } = await import("@/collab/session");
  return !live() && document.visibilityState === "hidden";
}

async function look() {
  timer = undefined;
  if (document.visibilityState !== "hidden") return;
  const quiet = linux.guestIdleMs();
  if (quiet >= GRACE_MS && (await mayRest())) { await linux.freezeDev(true); return; }
  if (document.visibilityState !== "hidden" || timer) return;
  timer = setTimeout(() => void look(), Math.max(GRACE_MS - quiet, 15_000));
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    clearTimeout(timer);
    timer = undefined;
    if (document.visibilityState === "hidden") timer = setTimeout(() => void look(), GRACE_MS);
    else void linux.freezeDev(false);
  });
}
