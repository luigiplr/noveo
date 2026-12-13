// A tab opened before a deploy still runs the old build, and the old build's lazy chunks are
// gone from the site once the new one is up: the next import() of one fails ("Failed to fetch
// dynamically imported module"). Instead of that error, say a new version is out and offer a
// reload (projects and chats are saved, so a reload loses nothing but a running turn).
import { toast } from "sonner";

const STALE = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i;

let told = false;

/** Whether `e` is a missing chunk of an older build; if so, says so once, with a Reload button. */
export function noteIfStale(e: unknown): boolean {
  const text = e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e ?? "");
  if (!STALE.test(text)) return false;
  if (!told) {
    told = true;
    toast("Noveo was just updated", {
      description: "Reload to get the new version. Your projects and chats are saved.",
      duration: Infinity,
      action: { label: "Reload", onClick: () => location.reload() },
    });
  }
  return true;
}

/** The text to show for an error: a missing chunk reads as the update it is. */
export const errorText = (e: unknown) => (noteIfStale(e) ? "Noveo was just updated. Reload the page to continue." : e instanceof Error ? e.message : String(e));

// Vite's own signal for a failed dynamic import, and any that nobody caught.
addEventListener("vite:preloadError", (e) => { if (noteIfStale((e as Event & { payload?: unknown }).payload)) e.preventDefault(); });
addEventListener("unhandledrejection", (e) => { if (noteIfStale(e.reason)) e.preventDefault(); });
