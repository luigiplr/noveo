// Whether this browser can run Noveo at all, asked before the app loads (DesktopGate.tsx). It
// tests for the features themselves, never the browser's name, so a browser that gains them is
// let in without a change here. Pure, with no imports (scripts/browser-support.test.mjs).

/**
 * "browser": it lacks what Linux and the agent run on. "storage": it has that, but this window
 * won't keep files (a private window in Firefox or Safari, or site data blocked).
 */
export type Trouble = "browser" | "storage";

type Scope = {
  crossOriginIsolated?: boolean;
  SharedArrayBuffer?: unknown;
  WebAssembly?: { Suspending?: unknown; promising?: unknown };
  indexedDB?: unknown;
  navigator?: { serviceWorker?: unknown; locks?: unknown; storage?: { getDirectory?: () => Promise<unknown> } };
};

/** A blocked API can throw when it's only looked at. */
const has = (look: () => unknown) => { try { return !!look(); } catch { return false; } };

export async function browserTrouble(scope: Scope = globalThis as Scope): Promise<Trouble | null> {
  // Threads for the kernel (shared memory on an isolated page), and JSPI for the kernel and the agent.
  if (!has(() => scope.crossOriginIsolated && scope.SharedArrayBuffer && scope.WebAssembly?.Suspending && scope.WebAssembly.promising)) return "browser";
  // Any browser with JSPI has these too, unless the window is private or site data is blocked.
  if (!has(() => scope.indexedDB && scope.navigator?.serviceWorker && scope.navigator.locks && scope.navigator.storage?.getDirectory)) return "storage";
  // Projects are kept here (src/projects.ts). A private window has the function, and refuses the call.
  try { await scope.navigator!.storage!.getDirectory!(); } catch { return "storage"; }
  return null;
}

/** A Chromium browser that lacks a feature is an old one: an update fixes it, where another browser has to be swapped. */
export const isChromium = (ua: string) => /\b(Chrome|Chromium)\/\d/.test(ua);
