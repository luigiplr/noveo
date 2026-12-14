// Updates for a copy installed by hand (Load unpacked, or a temporary add-on in Firefox). Browsers
// never update those: they ignore update_url, and Chrome won't install a .crx from outside its store.
// So the extension does the two parts it can. It asks noveo.dev for the latest version, at most every
// few hours, and shows a badge until it's installed (the popup and Noveo show the command to run
// again). And when the installer has put a newer build in its folder, it reloads itself, between
// requests. A store install updates the usual way, so none of this runs for it.
const LATEST = "https://noveo.dev/extension/version.json";
const EVERY = 6 * 60 * 60 * 1000;

/** The one-line installer; running it again updates the folder in place. */
export const INSTALL_COMMAND = `curl -fsSL https://noveo.dev/extension/install.sh | sh${import.meta.env.FIREFOX ? " -s -- firefox" : ""}`;

type Stored = { latest?: string; checkedAt?: number; reloadedFor?: string };
const stored = () => browser.storage.local.get(["latest", "checkedAt", "reloadedFor"]) as Promise<Stored>;

export const running = () => browser.runtime.getManifest().version;

/** a > b, for dotted numeric versions. */
export function newer(a: string, b: string): boolean {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

let byHand: Promise<boolean> | null = null;
/** Installed by hand (installType "development"). getSelf needs no "management" permission. */
const handInstalled = () => (byHand ??= (async () => {
  try { return (await browser.management.getSelf()).installType === "development"; } catch { return false; } // Safari may have no management API
})());

/** The version in the extension's folder right now: an unpacked extension's files are read from disk. */
export async function onDisk(): Promise<string | null> {
  try {
    const r = await fetch(browser.runtime.getURL("/manifest.json" as Parameters<typeof browser.runtime.getURL>[0]), { cache: "no-store" });
    return ((await r.json()) as { version?: string }).version ?? null;
  } catch {
    return null;
  }
}

/** A newer published version, if there is one. */
export async function available(): Promise<string | null> {
  const { latest } = await stored();
  return latest && newer(latest, running()) ? latest : null;
}

const action = () => browser.action ?? (browser as unknown as { browserAction: typeof browser.action }).browserAction;
async function badge() {
  const next = await available();
  await action().setBadgeText({ text: next ? "new" : "" });
  if (next) await action().setBadgeBackgroundColor({ color: "#2563eb" });
}

/** Asks noveo.dev for the latest version, unless it asked within the last few hours. */
export async function check(): Promise<void> {
  if (!(await handInstalled())) return;
  const { checkedAt = 0 } = await stored();
  if (Date.now() - checkedAt >= EVERY) {
    try {
      const r = await fetch(LATEST, { cache: "no-store", credentials: "omit" });
      const { version } = (await r.json()) as { version?: string };
      if (r.ok && version) await browser.storage.local.set({ latest: version, checkedAt: Date.now() });
    } catch {
      // Offline or blocked: try again next time.
    }
  }
  await badge();
}

// Requests in flight. A reload would cut them off, so it waits until there are none.
let busy = 0;
let lookedAt = 0;

/** Reloads into the build in the folder if it's a different version (once per version, so a build that won't load can't loop). */
async function reloadIfChanged(): Promise<void> {
  if (busy > 0 || !(await handInstalled())) return;
  const disk = await onDisk();
  if (!disk || disk === running()) return;
  const { reloadedFor } = await stored();
  if (reloadedFor === disk) return;
  await browser.storage.local.set({ reloadedFor: disk });
  // A request may have started while this waited on storage: then the next quiet moment does it.
  if (busy > 0) { await browser.storage.local.remove("reloadedFor"); return; }
  browser.runtime.reload();
}

export const updates = {
  /** When the background starts. */
  start() { void reloadIfChanged().then(check); },
  /** A request began. */
  begin() { busy++; },
  /** A request ended: with none left, look at the folder (at most once a minute) and the published version. */
  end() {
    busy = Math.max(0, busy - 1);
    if (busy > 0 || Date.now() - lookedAt < 60_000) return;
    lookedAt = Date.now();
    void reloadIfChanged().then(check);
  },
};
