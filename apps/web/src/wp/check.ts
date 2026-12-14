// check_preview, navigate and get_window_state for a WordPress project: the site runs on the
// WordPress host's origin (src/wp/host.ts), out of this page's reach. The panel reports which
// page it opened, its title and the PHP errors it printed; get_window_state asks the host for
// the page itself (its `snapshot` call).
import { nextSnapshotId, PilotError, stateOf, type WindowState, type WindowStateOptions } from "@/pilotPage";
import { hostState, navigate, siteSnapshot } from "./host";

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
  if (!errors.length) return `${head} No PHP errors while it loaded. get_window_state shows the page; \`wp eval\` checks what the code does.`;
  return `${head}\n\nPHP ERRORS\n${errors.slice(-8).map((e) => `${e.path}\n${e.message}`).join("\n\n")}`;
}

/** v0id-browser's navigate, for a WordPress project. */
export async function openPage(path: string): Promise<string> {
  const wait = notReady();
  if (wait) return wait;
  await navigate(path || "/");
  return `Opened ${path || "/"} in the WordPress panel.`;
}

/** get_window_state for a WordPress project: the host reads its own frame and sends it back. */
export async function siteWindowState(opts: WindowStateOptions): Promise<WindowState> {
  const wait = notReady();
  if (wait) throw new PilotError("no_page", wait);
  const id = nextSnapshotId();
  const s = await siteSnapshot(id, opts.include_screenshot !== false);
  const page = { id, route: s.path, geo: s.geo, elements: s.elements, text: s.text, settled: s.settled, ...(s.image ? { image: s.image } : {}) };
  return stateOf({ ...page, note: `${s.title ? `Title: “${s.title}”. ` : ""}A WordPress site: look, don't act. Clicking and typing work only in a Next.js preview; navigate opens a page.` }, opts);
}
