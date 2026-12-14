// WordPress's pane, toolbar and dialogs, loaded only when wanted: most projects aren't WordPress.
// The pane and toolbar load as soon as the open project is a WordPress one (ProjectPreview.tsx);
// the dialogs, which include New project, the first time one opens, or on hover or idle before.
import { lazy, Suspense } from "react";
import { useWpDialog } from "@/wp/dialogs";
import { lazyDialog, OnceOpen } from "../lazyDialog";

const loadPane = () => import("./WordPressPane");
const Pane = lazy(() => loadPane().then((m) => ({ default: m.WordPressPane })));
const Toolbar = lazy(() => loadPane().then((m) => ({ default: m.WordPressToolbar })));

/** The site's pane; until its code is here, the pane's own empty ground. */
export function WordPressPane() {
  return <Suspense fallback={<div className="absolute inset-0 bg-muted/40" />}><Pane /></Suspense>;
}

/** The site's toolbar; until its code is here, the space it fills. */
export function WordPressToolbar() {
  return <Suspense fallback={<span className="flex-1" />}><Toolbar /></Suspense>;
}

const Dialogs = lazyDialog(() => import("./WordPressDialogs").then((m) => m.WordPressDialogs));
export const preloadWordPressDialogs = Dialogs.preload;

/** Every WordPress dialog (WordPressDialogs.tsx), from the first time one opens. */
export function WordPressDialogs() {
  const open = useWpDialog() !== null;
  return <OnceOpen open={open} preload={Dialogs.preload}><Dialogs /></OnceOpen>;
}
