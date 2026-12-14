// Keeps the WordPress host in step with the factory: when the open project is a WordPress one
// (and Linux is up), its site opens in the host and its code syncs there; when it isn't, the
// host closes. Also gives Linux its `wp` command. Started once, by the preview (ProjectPreview).
import { exec, addHostCommand } from "@/linux";
import { getState, onFactory, type State } from "@/ui/factory";
import { closeSite, hostState, onHost, openSite, reloadSite, runPhp } from "./host";
import { resetSync, syncProject } from "./sync";
import { wpCommand } from "./guestCommand";
import type { WpSettings } from "./protocol";
import { activationOf } from "./starter";

export function wordpressOf(s: State): { id: string; wp: WpSettings } | null {
  const p = s.projects.find((x) => x.id === s.projectId);
  return p?.kind === "wordpress" && p.wp ? { id: p.id, wp: p.wp } : null;
}

let started = false;
let current: string | null = null;
let currentPhp: string | null = null;
let commandAdded = false;
let lastFilesRev = -1;
let filesTimer: number | undefined;

async function addCommand() {
  commandAdded = true;
  try {
    await addHostCommand("wp", wpCommand);
    // Host commands live in /run/kw/bin; a link puts `wp` on every shell's PATH.
    await exec("command -v wp >/dev/null 2>&1 || sudo -n ln -sf /run/kw/bin/wp /usr/local/bin/wp 2>/dev/null || true", 10_000);
  } catch (e) {
    console.warn("[wp] the wp command isn't available in Linux", e);
  }
}

async function open(id: string, wp: WpSettings) {
  resetSync();
  await openSite(id, wp);
  if (current !== id) return;
  await syncProject(id, true);
  // A new plugin or theme project: switch its code on, once (kept with the project).
  const what = wp.activated ? undefined : activationOf(wp);
  if (what) {
    await runPhp(`<?php
require '/wordpress/wp-load.php';
require_once ABSPATH . 'wp-admin/includes/plugin.php';
$plugin = ${JSON.stringify(what.plugin ?? "")};
$theme = ${JSON.stringify(what.theme ?? "")};
if ($plugin !== '' && file_exists(WP_PLUGIN_DIR . '/' . $plugin) && !is_plugin_active($plugin)) activate_plugin($plugin);
if ($theme !== '' && wp_get_theme($theme)->exists() && get_stylesheet() !== $theme) switch_theme($theme);
`);
    await markActivated(id);
    await reloadSite().catch(() => {});
  }
}

async function markActivated(id: string) {
  const { updateList } = await import("@/projects");
  await updateList((list) => { const p = list.find((x) => x.id === id); if (p?.wp) p.wp = { ...p.wp, activated: true }; });
}

function tick() {
  const s = getState();
  if (!s.linuxReady) return;
  if (!commandAdded) void addCommand();
  const wp = wordpressOf(s);
  if (wp) {
    if (current !== wp.id || currentPhp !== wp.wp.php) {
      current = wp.id;
      currentPhp = wp.wp.php;
      void open(wp.id, wp.wp).catch((e) => console.warn("[wp] open", e));
    } else if (s.filesRev !== lastFilesRev) {
      // The agent or the editor wrote: send it soon (writes come in bursts).
      clearTimeout(filesTimer);
      filesTimer = window.setTimeout(() => { if (current) void syncProject(current); }, 300);
    }
    lastFilesRev = s.filesRev;
  } else if (current) {
    current = null;
    currentPhp = null;
    resetSync();
    closeSite();
  }
}

/** Starts following the factory (once). */
export function startWordPress() {
  if (started) return;
  started = true;
  onFactory(tick);
  // The site came back after the host restarted by itself: send the code again.
  let phase = hostState().phase;
  onHost(() => {
    const now = hostState().phase;
    if (now === "ready" && phase !== "ready" && current) void syncProject(current, true);
    phase = now;
  });
  // Shell commands write without telling the factory: look every few seconds while visible.
  setInterval(() => {
    if (current && hostState().phase === "ready" && document.visibilityState === "visible") void syncProject(current);
  }, 3000);
  tick();
}
