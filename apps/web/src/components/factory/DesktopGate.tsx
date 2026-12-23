"use client";
// In front of the app (/app and /join): a page for a visitor it wouldn't work for, over a
// picture of a desktop (desktopScene.ts). A browser that lacks what Noveo runs on, or a window
// that can't keep files, stops here (src/browserSupport.ts). On a phone or tablet /app says
// Noveo is made for a computer, with a link to send over and, if the browser can run it, a way
// through; that choice is remembered in this browser. The factory doesn't load behind the page,
// so nothing big is downloaded. The pre-paint script in app/layout.tsx holds back the disk
// download on the same tests (PHONE_OK, TOUCH_ONLY, JSPI).
import { lazy, Suspense, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { browserTrouble, type Trouble } from "@/browserSupport";

// The page itself loads only when it shows: the server can't run it, and most visitors never need it.
const GatePage = lazy(() => import("./DesktopGatePage"));

/** Set once the visitor goes on anyway. Read by app/layout.tsx's DISK_WARM too. */
const PHONE_OK = "noveo.phoneOk";
/** A device whose main pointer is a finger: phones and tablets, not a narrow desktop window. */
const TOUCH_ONLY = "(hover: none) and (pointer: coarse)";

type Gate = { touch: boolean; phoneOk: boolean; trouble: Trouble | null };

async function look(): Promise<Gate> {
  const trouble = await browserTrouble();
  const touch = matchMedia(TOUCH_ONLY).matches;
  try {
    // To look at each page from a computer that needs none of them.
    const asked = new URLSearchParams(location.search).get("gate");
    if (asked === "1") return { touch: true, phoneOk: false, trouble };
    if (asked === "browser" || asked === "storage") return { touch, phoneOk: false, trouble: asked };
    // Automated browsers (smoke, e2e and ui checks) and anyone who chose to go on.
    return { touch, phoneOk: navigator.webdriver || !!localStorage.getItem(PHONE_OK), trouble };
  } catch {
    return { touch, phoneOk: false, trouble };
  }
}

let gate: Gate | null = null;
let looking = false;
const listeners = new Set<() => void>();
function set(next: Gate) {
  gate = next;
  for (const fn of listeners) fn();
}
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  if (!looking) { looking = true; void look().then(set); }
  return () => { listeners.delete(fn); };
};

function letThrough() {
  try { localStorage.setItem(PHONE_OK, "1"); } catch {}
  if (gate) set({ ...gate, phoneOk: true });
}

/** The factory, or the page in front of it. `phones`: a phone or tablet goes straight in (an invite). */
export function DesktopGate({ phones = false, children }: { phones?: boolean; children: ReactNode }) {
  // Null on the server, while hydrating and until the browser has answered: nothing renders yet.
  const g = useSyncExternalStore(subscribe, () => gate, () => null);
  if (!g) return null;
  const phone = g.touch && !phones && !g.phoneOk;
  if (!g.trouble && !phone) return children;
  // A phone's browser that can't run Noveo gets the phone's page: a computer is the answer there too.
  const why = g.touch && g.trouble !== "storage" ? "phone" : g.trouble ?? "phone";
  // Outside #root, which the welcome's pre-paint script may be hiding.
  return createPortal(<Suspense fallback={null}><GatePage why={why} onContinue={g.trouble ? undefined : letThrough} /></Suspense>, document.body);
}
