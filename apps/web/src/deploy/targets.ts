// Where a project can be deployed: one registry entry per target. Noveo's own hosting (Pro),
// Vercel, Cloudflare, Railway and the .zip download are built in and registered here, and so
// are a WordPress project's two (its linked live site, its wp-content); an extension's deploy
// targets register beside them (src/plugins/). Each target names the project kinds it serves, and
// its code loads only when it deploys.
import { Registry } from "@/registry";
import { accountState, HOSTING_LIVE } from "@/account/session";
import { getState } from "@/ui/factory/store";
import { LOGO_PATHS, NOVEO_DOT } from "./logos";
import { credentials, type CredentialProvider, type Credentials } from "./store";
import type { DeployContext, DeployOutcome, DeployRecord, ProviderId, SiteEnv } from "./types";

// Noveo hosting's sites (./noveo.ts, loaded only to publish: a static import here would pull
// fflate and modern-tar into the app's first chunk).
const SITES_DOMAIN = "noveo.site";

export type DeployTarget = {
  id: ProviderId;
  label: string;
  blurb: string;
  /** Needs a saved token or sign-in (./store credentials) before it deploys. */
  needsAccount: boolean;
  /**
   * Why it can't be offered from a tab, when it can't. Noveo has no servers, so a provider's
   * API must answer the browser (CORS). Checked 2026-12-12 with preflights from a page:
   * api.vercel.com allows any origin; api.cloudflare.com sends no CORS headers;
   * backboard.railway.com allows only https://railway.com. The code stays for the day they do.
   */
  blocked?: string;
  /** The API a blocked target calls, named in the Network dialog. */
  api?: string;
  /** Serves the app at a link (Publish, Keep in sync, the host's variables). A download isn't one. */
  host: boolean;
  /** The longest name the provider takes, after slugging. */
  nameMax: number;
  /** Its mark: SVG path data in a 24×24 box. */
  logo: string;
  /** The part of the mark drawn in the accent (the Noveo mark's dot). */
  logoAccent?: string;
  logoEvenOdd?: boolean;
  /** Where a deploy under `name` ends up, as shown before it runs (`env`: the site's environment). */
  hostname(name: string, last?: DeployRecord, env?: SiteEnv): string;
  /**
   * Where its account comes from when it isn't a saved token (Noveo hosting: the Noveo
   * account, src/account). Truthy when signed in.
   */
  account?: () => unknown;
  /** Noveo's own hosting: shown above the others in Publish, and only while it's offered (HOSTING_LIVE). */
  own?: boolean;
  /**
   * The project kinds it publishes (src/kinds.ts). Omitted: every kind but WordPress, whose
   * sites run on PHP and go to their own targets.
   */
  kinds?: string[];
  /**
   * Updates a site the person already runs (a WordPress site through Noveo Connect) instead of
   * hosting the app: no Keep in sync, no host variables, no database URL.
   */
  liveSite?: boolean;
  /** Runs the deploy. `cred` is the saved credential, already renewed, when `needsAccount` (none with `account`). */
  deploy(ctx: DeployContext, cred: unknown): Promise<DeployOutcome>;
  /** Puts another site's deploy (`from`, same host) live on ctx.site without building it again. */
  promote?(ctx: DeployContext, cred: unknown, from: DeployRecord): Promise<DeployOutcome>;
  /** Puts an earlier deploy of ctx.site live again. */
  rollback?(ctx: DeployContext, cred: unknown, to: DeployRecord): Promise<DeployOutcome>;
  /** Whether that deploy can go live again (Noveo keeps static versions, not server ones). */
  rollbackable?(rec: DeployRecord): boolean;
  /** Adds a domain to ctx.site on the host and says which DNS records to set (./domains.ts). */
  addDomain?(ctx: DeployContext, cred: unknown, domain: string): Promise<DomainSetup>;
};

/** A domain on a host: whether it already points there, and the records to set if not. */
export type DomainSetup = { ok: boolean; records: { type: string; name: string; value: string }[]; note?: string };

export const deployTargets = new Registry<DeployTarget>("deploy target");

/** A target by id. One that is gone (an extension removed since) reads as its id, blocked. */
export function targetOf(id: ProviderId): DeployTarget {
  return deployTargets.get(id) ?? {
    id, label: id, blurb: "", needsAccount: true, blocked: "This target isn't installed.", host: true, nameMax: 58, logo: LOGO_PATHS.zip, logoEvenOdd: true,
    hostname: (name) => name,
    deploy: async () => { throw new Error(`${id} isn't installed.`); },
  };
}

/** Whether a target can deploy now: its account is signed in or its token saved (a download always). */
export async function targetConnected(id: ProviderId): Promise<boolean> {
  const t = targetOf(id);
  if (t.account) return !!t.account();
  if (!t.needsAccount) return true;
  return !!(await credentials.get(id as CredentialProvider).catch(() => undefined));
}

/** A project's kind and WordPress link, as the deploys read them: the open project's, or the one with this id. */
export function openProject(id?: string) {
  const s = getState();
  const p = s.projects.find((x) => x.id === (id ?? s.projectId));
  return { id: p?.id ?? s.projectId, name: p?.name ?? "My app", kind: p?.kind ?? "next", wpSite: p?.wp?.site, wpSlug: p?.wp?.slug };
}

/** Whether a target serves projects of this kind (./targets `kinds`). */
const servesKind = (t: DeployTarget, kind: string) => (t.kinds ? t.kinds.includes(kind) : kind !== "wordpress");

/** Whether a target is offered here: for this kind of project, and Noveo's own hosting only while it's offered. */
export const targetOffered = (id: ProviderId, kind: string = openProject().kind) => deployTargets.has(id) && (!targetOf(id).own || HOSTING_LIVE) && servesKind(targetOf(id), kind);

/** The targets a kind of project is offered, in registry order (Noveo's own while it's offered). */
export const targetsFor = (kind: string): ProviderId[] => deployTargets.ids().filter((id) => targetOffered(id, kind));

/** The targets that serve the app at a link (Publish's hosts), in registry order. */
export const hostIds = (): ProviderId[] => deployTargets.list().filter((t) => t.host).map((t) => t.id);

// --- built in ------------------------------------------------------------------------------

// Hosted by us on noveo.site (./noveo): free with a Noveo account, more room with Pro. The account is Noveo's own (src/account), not a token.
deployTargets.register({
  id: "noveo", label: "Noveo", blurb: "Hosted by us, free", needsAccount: true, host: true, nameMax: 40, logo: LOGO_PATHS.noveo, logoAccent: NOVEO_DOT, own: true, kinds: ["next"],
  account: () => accountState().user,
  hostname: (name) => `${name}.${SITES_DOMAIN}`,
  deploy: async (ctx) => (await import("./noveo")).deployNoveo(ctx),
  promote: async (ctx, _cred, from) => (await import("./noveo")).pointNoveo(ctx, from),
  rollback: async (ctx, _cred, to) => (await import("./noveo")).pointNoveo(ctx, to),
  rollbackable: (rec) => rec.mode === "static" && !!rec.id,
});

// Next.js, a Vite app, and an Expo app's web build (./vercel `vercelBuild`). The other Node
// frameworks keep their base path at /preview in their own config files, which a host build would
// keep too; a plain HTML site can have pages a Vite build wouldn't take.
deployTargets.register({
  id: "vercel", label: "Vercel", blurb: "Full Next.js", needsAccount: true, host: true, nameMax: 58, logo: LOGO_PATHS.vercel, kinds: ["next", "vite", "expo"],
  // Production answers at the project's name; the other environments at an alias of their own.
  hostname: (name, _last, env) => `${env && env !== "production" ? `${name}-${env === "development" ? "dev" : env}` : name}.vercel.app`,
  async deploy(ctx, cred) {
    const [{ deployVercel }, { freshVercelCredential }] = await Promise.all([import("./vercel"), import("./vercelSignIn")]);
    return deployVercel(ctx, await freshVercelCredential(cred as Credentials["vercel"]));
  },
  async promote(ctx, cred, from) {
    const [{ promoteVercel }, { freshVercelCredential }] = await Promise.all([import("./vercel"), import("./vercelSignIn")]);
    return promoteVercel(ctx, await freshVercelCredential(cred as Credentials["vercel"]), from);
  },
  async rollback(ctx, cred, to) {
    const [{ rollbackVercel }, { freshVercelCredential }] = await Promise.all([import("./vercel"), import("./vercelSignIn")]);
    return rollbackVercel(ctx, await freshVercelCredential(cred as Credentials["vercel"]), to);
  },
  // Vercel rolls production back; a preview deployment is only ever its own link.
  rollbackable: (rec) => !!rec.id,
  async addDomain(ctx, cred, domain) {
    const [{ addVercelDomain }, { freshVercelCredential }] = await Promise.all([import("./vercel"), import("./vercelSignIn")]);
    return addVercelDomain(ctx, await freshVercelCredential(cred as Credentials["vercel"]), domain);
  },
});

deployTargets.register({
  id: "cloudflare", label: "Cloudflare", blurb: "Workers", needsAccount: true, host: true, nameMax: 54, logo: LOGO_PATHS.cloudflare, kinds: ["next"],
  blocked: "Cloudflare's API doesn't accept calls from a browser tab.", api: "https://api.cloudflare.com",
  // A Worker's account subdomain is known once it has deployed.
  hostname: (name, last) => `${name}.${last?.url.match(/^https:\/\/[^./]+\.([^./]+)\.workers\.dev/)?.[1] ?? "…"}.workers.dev`,
  deploy: async (ctx, cred) => (await import("./cloudflare")).deployCloudflare(ctx, cred as Credentials["cloudflare"]),
});

deployTargets.register({
  id: "railway", label: "Railway", blurb: "Node server", needsAccount: true, host: true, nameMax: 58, logo: LOGO_PATHS.railway, kinds: ["next"],
  blocked: "Railway's API only accepts calls from railway.com.", api: "https://backboard.railway.com",
  hostname: (name) => `${name}-production.up.railway.app`,
  deploy: async (ctx, cred) => (await import("./railway")).deployRailway(ctx, cred as Credentials["railway"]),
});

deployTargets.register({
  id: "zip", label: "Download", blurb: "Source .zip", needsAccount: false, host: false, nameMax: 58, logo: LOGO_PATHS.zip, logoEvenOdd: true,
  hostname: (name) => `${name}.zip`,
  deploy: (ctx) => exportZip(ctx),
});

// WordPress (src/wp): the linked live site, through the Noveo Connect plugin (./wordpress), and
// the site's wp-content as a .zip. The live site is "connected" once the project links one.
deployTargets.register({
  id: "wp-live", label: "Live site", blurb: "Your WordPress", needsAccount: true, host: true, liveSite: true, kinds: ["wordpress"], nameMax: 58, logo: LOGO_PATHS["wp-live"],
  account: () => openProject().wpSite,
  hostname: () => { const site = openProject().wpSite; return site ? new URL(site).host : "Not linked"; },
  deploy: async (ctx) => (await import("./wordpress")).pushLive(ctx),
});

deployTargets.register({
  id: "wp-zip", label: "Download", blurb: "wp-content .zip", needsAccount: false, host: false, kinds: ["wordpress"], nameMax: 58, logo: LOGO_PATHS["wp-zip"], logoEvenOdd: true,
  hostname: (name) => `${name}-wp-content.zip`,
  deploy: async (ctx) => (await import("./wordpress")).downloadWpContent(ctx),
});

/** The project's source as a .zip, with a next.config and scripts that work outside Noveo. */
async function exportZip(ctx: DeployContext): Promise<DeployOutcome> {
  ctx.log("Packing the project as a .zip", "step");
  const [{ forHost }, { download, zip }] = await Promise.all([import("./source"), import("./archive")]); // fflate, only when exporting
  const files = forHost(await ctx.guest.source(ctx), ctx.log, "", ctx.kind);
  const bytes = zip(files, ctx.name);
  const filename = `${ctx.name}.zip`;
  download(bytes, filename, "application/zip");
  ctx.log(`Saved ${filename} (${(bytes.length / 1024).toFixed(0)} KiB): unzip, then pnpm install && pnpm dev.`, "ok");
  return { url: filename };
}
