// Dialogs most visits never open load on first open, not with the app. lazyDialog() pairs a
// React.lazy component with preload(), which OnceOpen calls once the tab is idle after boot (as
// App.tsx does for Settings) and a trigger can call on hover or focus, so the code is usually
// here before the dialog opens. OnceOpen mounts the dialog the first time it opens and keeps it
// mounted: Radix plays the open animation on mount (CSS keyframes run on insertion), and the
// close animation needs it still there.
import { lazy, Suspense, useEffect, useState, type ComponentType, type ReactNode } from "react";

export function lazyDialog<P extends object>(load: () => Promise<ComponentType<P>>) {
  let loading: Promise<{ default: ComponentType<P> }> | undefined;
  const get = () => (loading ??= load().then(
    (c) => ({ default: c }),
    (e: unknown) => { loading = undefined; throw e; }, // a failed chunk load can be tried again
  ));
  const preload = () => void get().catch(() => {});
  return Object.assign(lazy(get), { preload });
}

/** Runs fn when the tab is idle, as App.tsx's own prefetch does; returns a cancel. */
export function whenIdle(fn: () => void): () => void {
  // Safari has no requestIdleCallback.
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback(fn, { timeout: 15_000 });
    return () => cancelIdleCallback(id);
  }
  const t = setTimeout(fn, 3000);
  return () => clearTimeout(t);
}

/** Its children from the first time `open` is true on; until then nothing, and `preload` when idle. */
export function OnceOpen({ open, preload, children }: { open: boolean; preload: () => void; children: ReactNode }) {
  const [seen, setSeen] = useState(open);
  if (open && !seen) setSeen(true);
  useEffect(() => (seen ? undefined : whenIdle(preload)), [seen, preload]);
  return seen ? <Suspense fallback={null}>{children}</Suspense> : null;
}
