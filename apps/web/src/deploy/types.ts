/** A deploy target's id in the registry (./targets): a built-in one, or an extension's. */
export type ProviderId = string;
/** "wp-live": a WordPress project's linked live site (./wordpress); "wp-zip": its wp-content as a .zip. */
export type BuiltinProviderId = "noveo" | "vercel" | "cloudflare" | "railway" | "zip" | "wp-live" | "wp-zip";

export type LogLevel = "info" | "step" | "warn" | "error" | "build" | "ok";
export type LogLine = { t: number; level: LogLevel; text: string };

/** A deployment of a project to one site (kept per Noveo project, newest first in Site.history). */
export type DeployRecord = {
  provider: ProviderId;
  url: string;
  at: number;
  /** The provider's deployment id, and a link to it in the provider's dashboard. */
  id?: string;
  dashboard?: string;
  /** Cloudflare: which build ran ("vinext" or "static"). */
  mode?: string;
  /** The fingerprint of the shipped files when it started (Guest.fingerprint), for Keep in sync. */
  hash?: string;
  /** How it got there when it wasn't a fresh build: promoted from another site's deploy, or rolled back to. */
  via?: "promote" | "rollback";
  /** Whether the site answered right after (./check.ts). */
  health?: { ok: boolean; status?: number; note?: string };
};

/** Which audience a site serves. Production is the live site; the others are for checking first. */
export type SiteEnv = "production" | "preview" | "development";
/** When a site updates by itself: only on a click, after each agent turn, or after every quiet change (Keep in sync). */
export type SiteUpdates = "click" | "turn" | "change";

/**
 * One place a project is published (./sites.ts): a host, the name on it, an environment, and
 * its deploys. A project has any number; one is the Publish button's default.
 */
export type Site = {
  id: string;
  provider: ProviderId;
  /** The name on the host (project, Worker, Railway project, noveo.site name), already slugged. */
  name: string;
  env: SiteEnv;
  updates: SiteUpdates;
  /** The team or account it deploys to, when not the connected credential's own choice. */
  account?: { id: string | null; name: string };
  /** Newest first, at most HISTORY_MAX (./sites.ts). */
  history: DeployRecord[];
  /** Provider-side ids to reuse (Railway's project, environment and service). */
  ids?: { railway?: { projectId: string; environmentId: string; serviceId: string; domain?: string } };
  /** A domain added to the host for this site (./domains.ts). */
  domain?: string;
  /** Build from GitHub: the host builds what is pushed to this repository's branch (./github.ts). */
  github?: { owner: string; name: string; branch: string; sha?: string };
  createdAt: number;
};

export type ProjectDeployPrefs = {
  /** The project's sites (./sites.ts). Missing on prefs saved before sites: sitesOf() makes them from the fields below. */
  sites?: Site[];
  /** The Publish button's site, when chosen; otherwise primaryOf() picks one. */
  primary?: string | null;
  /** The target chosen last for this project. */
  target: ProviderId | null;
  /** The name used on each provider (project / Worker / Railway project). */
  names: Partial<Record<ProviderId, string>>;
  last: Partial<Record<ProviderId, DeployRecord>>;
  /** Provider-side ids to reuse (Railway's project, environment and service). */
  ids: { railway?: { projectId: string; environmentId: string; serviceId: string; domain?: string } };
  /** Keep in sync: the provider this project redeploys to after its files change (./sync). */
  link?: { provider: ProviderId; since: number } | null;
  /** The parts chosen last per target, for a target that ships a choice (a WordPress site's plugin and theme folders). */
  picks?: Partial<Record<ProviderId, string[]>>;
};

export type SourceFile = { path: string; bytes: Uint8Array };

/** What a deployer gets: a log, a cancel signal, the network to use. */
export type DeployContext = {
  guest: Guest;
  log: (text: string, level?: LogLevel) => void;
  /** Progress of the current phase, 0..1, or null when unknown. */
  progress: (phase: string, fraction: number | null) => void;
  signal: AbortSignal;
  net: typeof fetch;
  projectId: string;
  /** The project's display name in Noveo. */
  projectName: string;
  /** What the project is (src/kinds.ts): "next", another Node framework, or "wordpress". */
  kind: string;
  /** The parts to ship, for a target that takes a choice (a WordPress site's plugin and theme folders). */
  pick?: string[];
  /** The name to use on the provider (already slugged). */
  name: string;
  /** The site being published (./sites.ts). Absent only in a download, which has none. */
  site?: Site;
  /** Variables the host gets (the project's secrets and DATABASE_URL, ./envVars): never logged, never in an uploaded file. */
  env: Record<string, string>;
  /** A Turnstile token, for a free account's first publish of a new noveo.site name (./noveo.ts). */
  human?: string;
};

export type DeployOutcome = { url: string; id?: string; dashboard?: string; mode?: string };

export class DeployError extends Error {
  /** `code` "drops": a production migration drops data and waits for a yes (./data.ts). "human": a new noveo.site needs the Turnstile check (./noveo.ts). */
  constructor(message: string, readonly hint?: string, readonly code?: "drops" | "human") {
    super(message);
  }
}

/** What the deployers need from the guest (src/deploy/guest.ts; a fixture in tests). */
export type Guest = {
  /** The open app's files. */
  source(ctx: Pick<DeployContext, "log" | "progress" | "signal">): Promise<SourceFile[]>;
  /** Whether vinext and @cloudflare/vite-plugin are installed in the app's node_modules. */
  hasVinext(): Promise<boolean>;
  /** One hash over the files a deploy ships, or undefined when it can't tell (always deploy). */
  fingerprint?(): Promise<string | undefined>;
  /** The .sql files in one of the app's folders (db/migrations, supabase/migrations), by name. */
  migrations?(dir: string): Promise<{ name: string; text: string }[]>;
  /** Every text file under one of the app's folders (supabase/functions), by path from the app's root. */
  folder?(dir: string): Promise<{ path: string; text: string }[]>;
  /**
   * Builds a copy of the app in the guest; returns the output's files (paths relative to `out`).
   * `env`: the build's environment (NEXT_PUBLIC_* only, ./envVars buildEnv), never written into the copy.
   */
  build(kind: "static" | "vinext", opts: { name: string; ctx: Pick<DeployContext, "log" | "progress" | "signal">; env?: Record<string, string> }): Promise<BuildOutput>;
};

export type BuildOutput = {
  kind: "static" | "vinext";
  /** Static: every file of out/. vinext: the Worker's files (dist/server) and the assets (dist/client). */
  assets: SourceFile[];
  server?: SourceFile[];
  /** vinext: dist/server/wrangler.json, parsed. */
  wrangler?: WranglerConfig;
};

/** The parts of a build's wrangler.json the deploys read; the rest stays unknown. */
export type WranglerConfig = {
  main?: string;
  compatibility_date?: string;
  compatibility_flags?: string[];
  assets?: {
    binding?: string;
    directory?: string;
    html_handling?: "auto-trailing-slash" | "force-trailing-slash" | "drop-trailing-slash" | "none";
    not_found_handling?: "none" | "404-page" | "single-page-application";
    run_worker_first?: string[] | boolean;
  };
  [key: string]: unknown;
};
