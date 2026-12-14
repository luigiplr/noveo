// check_preview and navigate for a WordPress project: the site runs on the WordPress host's
// origin (src/wp/host.ts), so the page's text can't be read from here. What can be said is
// which page the panel opened, its title, and the PHP errors it printed while loading.
import { hostState, navigate } from "./host";

const SETTLE_MS = 2500;

function notReady(): string | null {
  const h = hostState();
  if (h.phase === "ready") return null;
  if (h.phase === "error") return `The WordPress site didn't start: ${h.error ?? "no details"}. Tell the user; reloading the page usually brings it back.`;
  return h.project ? "WordPress is still starting in the panel. Try again in a moment." : "No WordPress site is open.";
}

/** Opens `path` (default: the page the panel shows) and reports the PHP errors since. */
export async function checkSite(path?: string): Promise<string> {
  const wait = notReady();
  if (wait) return wait;
  const route = path ? (path.startsWith("/") ? path : `/${path}`) : hostState().path;
  const since = Date.now();
  await navigate(route);
  await new Promise((r) => setTimeout(r, SETTLE_MS));
  const h = hostState();
  const errors = h.errors.filter((e) => e.at >= since);
  const head = `Opened ${h.path || route}${h.title ? ` (“${h.title}”)` : ""} in the WordPress panel.`;
  if (!errors.length) return `${head} No PHP errors while it loaded. The page's text isn't readable from here: \`wp eval\` checks what the code does.`;
  return `${head}\n\nPHP ERRORS\n${errors.slice(-8).map((e) => `${e.path}\n${e.message}`).join("\n\n")}`;
}

/** v0id-browser's navigate, for a WordPress project. */
export async function openPage(path: string): Promise<string> {
  const wait = notReady();
  if (wait) return wait;
  await navigate(path || "/");
  return `Opened ${path || "/"} in the WordPress panel.`;
}
