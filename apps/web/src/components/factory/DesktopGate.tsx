"use client";
// /app on a phone or tablet: a page that says Noveo is made for a computer, over a picture of a
// phone growing into a desktop (desktopScene.ts), with a link to send over and a way through.
// The factory doesn't load behind it, so a phone downloads nothing big until the visitor
// chooses to go on; that choice is remembered in this browser. The pre-paint script in
// app/layout.tsx holds back the disk download on the same test (PHONE_OK, TOUCH_ONLY).
import { lazy, Suspense, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

// The page itself loads only when it shows: the server can't run it, and a computer never needs it.
const GatePage = lazy(() => import("./DesktopGatePage"));

/** Set once the visitor goes on anyway. Read by app/layout.tsx's DISK_WARM too. */
const PHONE_OK = "noveo.phoneOk";
/** A device whose main pointer is a finger: phones and tablets, not a narrow desktop window. */
const TOUCH_ONLY = "(hover: none) and (pointer: coarse)";

type Gate = "pending" | "show" | "pass";

function firstGate(): Gate {
  try {
    const q = new URLSearchParams(location.search).get("gate");
    if (q === "1") return "show"; // to look at it from a computer
    // Automated browsers (smoke, e2e and ui checks) and anyone who chose to go on.
    if (navigator.webdriver || localStorage.getItem(PHONE_OK)) return "pass";
  } catch {}
  return matchMedia(TOUCH_ONLY).matches ? "show" : "pass";
}

let gate: Gate | null = null;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const read = () => (gate ??= firstGate());

function letThrough() {
  try { localStorage.setItem(PHONE_OK, "1"); } catch {}
  gate = "pass";
  for (const fn of listeners) fn();
}

/** The factory, or on a touch device the gate in front of it until the visitor goes on. */
export function DesktopGate({ children }: { children: ReactNode }) {
  // "pending" on the server and while hydrating: neither the gate nor the factory renders there.
  const state = useSyncExternalStore(subscribe, read, (): Gate => "pending");
  if (state === "pending") return null;
  if (state === "pass") return children;
  // Outside #root, which the welcome's pre-paint script may be hiding.
  return createPortal(<Suspense fallback={null}><GatePage onContinue={letThrough} /></Suspense>, document.body);
}
