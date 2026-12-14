// Where a project can be deployed: one registry entry per target. Vercel, Cloudflare, Railway
// and the .zip download are built in and registered here; an extension's deploy targets
// register beside them (src/ext/). Each target's code loads only when it deploys.
import { Registry } from "@/registry";
import { LOGO_PATHS } from "./logos";
import type { Credentials } from "./store";
import type { DeployContext, DeployOutcome, DeployRecord, ProviderId } from "./types";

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
  logoEvenOdd?: boolean;
  /** Where a deploy under `name` ends up, as shown before it runs. */
  hostname(name: string, last?: DeployRecord): string;
  /** Runs the deploy. `cred` is the saved credential, already renewed, when `needsAccount`. */
  deploy(ctx: DeployContext, cred: unknown): Promise<DeployOutcome>;
};

export const deployTargets = new Registry<DeployTarget>("deploy target");

/** A target by id. One that is gone (an extension removed since) reads as its id, blocked. */
export function targetOf(id: ProviderId): DeployTarget {
  return deployTargets.get(id) ?? {
    id, label: id, blurb: "", needsAccount: true, blocked: "This target isn't installed.", host: true, nameMax: 58, logo: LOGO_PATHS.zip, logoEvenOdd: true,
    hostname: (name) => name,
    deploy: async () => { throw new Error(`${id} isn't installed.`); },
  };
}

/** The targets that serve the app at a link (Publish's hosts), in registry order. */
export const hostIds = (): ProviderId[] => deployTargets.list().filter((t) => t.host).map((t) => t.id);

// --- built in ------------------------------------------------------------------------------

deployTargets.register({
  id: "vercel", label: "Vercel", blurb: "Full Next.js", needsAccount: true, host: true, nameMax: 58, logo: LOGO_PATHS.vercel,
  hostname: (name) => `${name}.vercel.app`,
  async deploy(ctx, cred) {
    const [{ deployVercel }, { freshVercelCredential }] = await Promise.all([import("./vercel"), import("./vercelSignIn")]);
    return deployVercel(ctx, await freshVercelCredential(cred as Credentials["vercel"]));
  },
});

deployTargets.register({
  id: "cloudflare", label: "Cloudflare", blurb: "Workers", needsAccount: true, host: true, nameMax: 54, logo: LOGO_PATHS.cloudflare,
  blocked: "Cloudflare's API doesn't accept calls from a browser tab.", api: "https://api.cloudflare.com",
  // A Worker's account subdomain is known once it has deployed.
  hostname: (name, last) => `${name}.${last?.url.match(/^https:\/\/[^./]+\.([^./]+)\.workers\.dev/)?.[1] ?? "…"}.workers.dev`,
  deploy: async (ctx, cred) => (await import("./cloudflare")).deployCloudflare(ctx, cred as Credentials["cloudflare"]),
});

deployTargets.register({
  id: "railway", label: "Railway", blurb: "Node server", needsAccount: true, host: true, nameMax: 58, logo: LOGO_PATHS.railway,
  blocked: "Railway's API only accepts calls from railway.com.", api: "https://backboard.railway.com",
  hostname: (name) => `${name}-production.up.railway.app`,
  deploy: async (ctx, cred) => (await import("./railway")).deployRailway(ctx, cred as Credentials["railway"]),
});

deployTargets.register({
  id: "zip", label: "Download", blurb: "Source .zip", needsAccount: false, host: false, nameMax: 58, logo: LOGO_PATHS.zip, logoEvenOdd: true,
  hostname: (name) => `${name}.zip`,
  deploy: (ctx) => exportZip(ctx),
});

/** The project's source as a .zip, with a next.config and scripts that work outside Noveo. */
async function exportZip(ctx: DeployContext): Promise<DeployOutcome> {
  ctx.log("Packing the project as a .zip", "step");
  const [{ forHost }, { download, zip }] = await Promise.all([import("./source"), import("./archive")]); // fflate, only when exporting
  const files = forHost(await ctx.guest.source(ctx), ctx.log);
  const bytes = zip(files, ctx.name);
  const filename = `${ctx.name}.zip`;
  download(bytes, filename, "application/zip");
  ctx.log(`Saved ${filename} (${(bytes.length / 1024).toFixed(0)} KiB): unzip, then pnpm install && pnpm dev.`, "ok");
  return { url: filename };
}
