// The messages between Noveo and its WordPress host (apps/wp-host, served from wp.noveo.dev).
//
// Noveo embeds the host in an iframe (`hostUrl`), and the two talk only by postMessage, each
// checking the other's origin. The host runs PHP and WordPress (WordPress Playground's
// packages, GPL) in its own origin and keeps each project's site in that origin's OPFS.
// Nothing in either direction leaves the visitor's browser.
//
// Files: Noveo owns a WordPress project's code (its wp-content minus the database and
// uploads) on the Linux disk. It sends that code to the host (`sync`); the host keeps the
// rest of the site (WordPress core, the database, uploads, anything installed from the admin).
// Paths are relative to wp-content and use "/".

import type { Geometry, PageElement, PageImage } from "@noveo/page-snapshot";

const WP_HOST_ORIGIN_PROD = "https://wp.noveo.dev";
/** The host's dev server (apps/wp-host: `pnpm --filter @noveo/wp-host dev`). */
const WP_HOST_ORIGIN_DEV = "http://localhost:5280";
/** The same dev server through portless (`pnpm dev`, mise.toml). */
const WP_HOST_ORIGIN_PORTLESS = "https://wp.noveo.localhost";

/** Origins allowed to drive a host: Noveo's own, and local dev. */
export const NOVEO_ORIGINS = [
  "https://noveo.dev",
  "https://www.noveo.dev",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "https://noveo.localhost",
];

export type PhpVersion = "8.4" | "8.3" | "8.2" | "8.1" | "7.4";
export const PHP_VERSIONS: PhpVersion[] = ["8.4", "8.3", "8.2", "8.1", "7.4"];
export const DEFAULT_PHP: PhpVersion = "8.3";

/** How a WordPress project began (the New project dialog). */
export type WpStart = "plugin" | "theme" | "empty" | "backup" | "live";

/** A WordPress project's settings, kept with the project (src/projects.ts ProjectMeta.wp). */
export type WpSettings = {
  start: WpStart;
  php: PhpVersion;
  /** The plugin's or theme's folder name, for "plugin" and "theme" projects. */
  slug?: string;
  /** A linked live site (Noveo Connect), by its address. The token is kept apart (src/wp/connect.ts). */
  site?: string;
  /** Whether the new plugin or theme was switched on in its site yet (once, on its first open). */
  activated?: boolean;
};

export type FileEntry = { path: string; data: Uint8Array };
/** A small in-memory backup, or a picked file read in slices by the host. */
export type BackupData = Uint8Array | Blob;

// --- Noveo → host -------------------------------------------------------------------------
export type ToHost =
  /** Boots WordPress for `project` (restored from the host's storage, or installed fresh). */
  | { type: "boot"; id: number; project: string; php: PhpVersion; activate?: { plugin?: string; theme?: string } }
  /** Writes and removes files under wp-content. */
  | { type: "sync"; id: number; write: FileEntry[]; remove: string[] }
  /** Shows a path of the site in the host's frame ("/", "/wp-admin/"). */
  | { type: "navigate"; id: number; path: string }
  | { type: "reload"; id: number }
  /** Runs PHP with WordPress loaded (wp-load.php is required first). */
  | { type: "php"; id: number; code: string }
  /** The whole site as a zip: wp-content (database included) and a WordPress-standard SQL dump. */
  | { type: "export"; id: number }
  /**
   * Restores a backup into this project's site: its database and uploads stay in the host, and
   * the code under wp-content comes back in the reply for Noveo to put on the disk.
   */
  | { type: "restore"; id: number; name: string; data: BackupData; skipUploads?: boolean }
  /**
   * The page the frame shows, as the agent's get_window_state sees it (SiteSnapshot): its
   * interactive elements, text and, with `screenshot`, the visible viewport as a PNG.
   */
  | { type: "snapshot"; id: number; snapshotId: string; screenshot: boolean }
  /** Forgets a project's site (it was deleted in Noveo). */
  | { type: "forget"; id: number; project: string }
  /** Resolves once the last restore's site is saved to storage (a restore replies before that). */
  | { type: "saved"; id: number };

// --- host → Noveo -------------------------------------------------------------------------
export type FromHost =
  /** The host page loaded and listens. */
  | { type: "hello"; version: string }
  /** Boot progress, a few words a person can read. */
  | { type: "progress"; caption: string; fraction?: number }
  /** The frame's page changed (path within the site, e.g. "/wp-admin/plugins.php"). */
  | { type: "location"; path: string; title?: string }
  /** A PHP fatal error or warning a page printed, for the agent's diagnostics. */
  | { type: "php-error"; message: string; path: string }
  | { type: "reply"; id: number; ok: true; value?: unknown }
  | { type: "reply"; id: number; ok: false; error: string };

/** What `restore` replies with. */
export type RestoreResult = {
  /** Code under wp-content (plugins, themes, mu-plugins), for the project's disk. */
  files: FileEntry[];
  /** The backup's WordPress version, if it said. */
  wpVersion?: string;
  /** The site address the backup came from, replaced by the host's own. */
  siteUrl?: string;
  tables: number;
  /** Uploads left out (skipUploads), in bytes. */
  skippedUploads: number;
  /** Active plugins the browser can't run (they need a server: caches, image services). */
  unsupported: string[];
};

/** What `snapshot` replies with. */
export type SiteSnapshot = {
  /** Path within the site, e.g. "/wp-admin/plugins.php". */
  path: string;
  title: string;
  geo: Geometry;
  elements: PageElement[];
  text: string;
  image?: PageImage;
  /** False when the page was still loading after the host's wait. */
  settled: boolean;
};

/** What `php` replies with. */
export type PhpResult = { text: string; errors: string; exitCode: number };

export function hostOrigin(): string {
  if (typeof location !== "undefined" && location.hostname.endsWith(".localhost")) return WP_HOST_ORIGIN_PORTLESS;
  if (typeof location !== "undefined" && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return WP_HOST_ORIGIN_DEV;
  return WP_HOST_ORIGIN_PROD;
}
