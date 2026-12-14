// The open project in the address bar, /app/<id>, so a project can be bookmarked or shared
// between this browser's tabs. Projects live in this browser only: an id it doesn't know
// opens the usual project instead, and the address follows.

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The project the address asks for, if any. */
export function urlProject(): string | null {
  const m = /^\/app\/([^/]+)\/?$/.exec(location.pathname);
  const id = m?.[1];
  return id && ID.test(id) ? id : null;
}

/** Puts project `id` in the address, keeping its query and hash; no new history entry. */
export function showProjectInUrl(id: string | null) {
  if (!location.pathname.startsWith("/app")) return;
  const path = id && ID.test(id) ? `/app/${id}` : "/app";
  if (location.pathname === path) return;
  try { history.replaceState(history.state, "", path + location.search + location.hash); } catch {}
}
