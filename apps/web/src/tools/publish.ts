// publish: the agent puts the open project live on one of its sites, after the person says yes on
// a card in the chat (src/deploy/approvals.ts). It only uses hosts already connected in Publish; it
// never sees a token, and it can't connect an account, start a download or skip the security
// check. Production always asks, and its card says real visitors see it.
import type { HostTool } from "./types";

type Input = { site?: string; target?: string; promote?: boolean; folders?: string[] };
const ENVS = ["production", "preview", "development"] as const;

export function publishTool(): HostTool {
  return {
    name: "publish",
    description:
      "Publishes the open project to one of its sites (each has a host and an environment: production, preview or development), or pushes a WordPress project's plugin and theme folders to its linked live site. The person approves each call on a card in the chat; if they decline, don't call it again unless they ask. Leave `site` out for the project's default site, which is never production when there's another. Prefer preview for checking a change, and production only when the person asks for it. `promote` (with site production): puts the newest preview or development deploy of the same host live on production without building again. Next.js and Expo apps run the security check first: fix every must-fix it returns, then call again. Migrations in db/migrations or supabase/migrations run on the site's database first. Returns the live URL, or why it didn't publish.",
    idempotent: false,
    writes: true,
    inputSchema: {
      type: "object",
      properties: {
        site: { type: "string", description: "production, preview, development, or a site's name. Left out: the default site." },
        target: { type: "string", description: "A host for a new site when the project has none there: vercel, cloudflare, railway, noveo (Next.js), vercel (Vite, Expo), or wp-live (WordPress)." },
        promote: { type: "boolean", description: "With site production: promote the newest preview deploy instead of building." },
        folders: { type: "array", items: { type: "string" }, description: "WordPress only: the folders to push, like plugins/my-plugin or themes/my-theme." },
      },
    },
    async execute(raw, ctx) {
      const input = (raw ?? {}) as Input;
      const [{ openProject, targetOf, targetsFor, targetConnected }, { projectPrefs }, { deployRun }, deploy, { requestPublish }, sitesMod] = await Promise.all([
        import("@/deploy/targets"), import("@/deploy/store"), import("@/deploy/state"), import("@/deploy"), import("@/deploy/approvals"), import("@/deploy/sites"),
      ]);
      const proj = openProject();
      if (!proj.id) return "No project is open.";
      // Downloads stay a click in Publish: only targets that put the project somewhere.
      const offered = targetsFor(proj.kind).filter((id) => targetOf(id).host);
      if (!offered.length) return `A ${proj.kind} project can't be published from here yet. The person can download it from Publish.`;
      const prefs = await projectPrefs.get(proj.id);
      const sites = sitesMod.sitesOf(prefs).filter((s) => offered.includes(s.provider));
      if (input.target && !offered.includes(input.target)) return `${input.target} isn't offered for this project. Choose one of: ${offered.join(", ")}.`;

      // Which site: by environment or name, else the default; a new one when there's none yet.
      const want = input.site?.trim().toLowerCase();
      const env = (ENVS as readonly string[]).includes(want ?? "") ? (want as (typeof ENVS)[number]) : undefined;
      let site =
        want && !env ? sites.find((s) => s.name === want || s.id === want) :
        env ? sitesMod.primaryOf(sites.filter((s) => s.env === env && (!input.target || s.provider === input.target)), prefs.primary) :
        input.target ? sitesMod.primaryOf(sites.filter((s) => s.provider === input.target), prefs.primary) :
        sitesMod.primaryOf(sites, prefs.primary);
      if (want && !env && !site) return `There's no site named ${want}. Sites: ${sites.map((s) => `${s.name} (${s.env})`).join(", ") || "none yet"}.`;
      const fallback = proj.kind === "wordpress" ? "wp-live" : offered.includes("vercel") ? "vercel" : offered[0]!;
      const target = site?.provider ?? input.target ?? sites[0]?.provider ?? fallback;
      const t = targetOf(target);
      if (deployRun().status === "running") return "Another publish is running. Wait for it to finish, then try again.";

      // Setting up stays with the person, in Publish: the card says what's missing and opens it.
      const setup = async (reason: string) => {
        const a = await requestPublish({ kind: "setup", target, projectName: proj.name, reason }, ctx.signal);
        return a === "publish"
          ? `${t.label} isn't set up yet (${reason}). Publish is open for the person to finish it; call publish again once they say it's done.`
          : `${t.label} isn't set up yet (${reason}), and the person closed the card. Don't call publish again unless they ask.`;
      };
      if (!(await targetConnected(target))) return setup(t.liveSite ? "no live site linked" : `no ${t.label} account connected`);
      if (deploy.needsBridge(target) && !(await (await import("@/deploy/reach")).canReachBlocked())) return setup("it needs Noveo Relay or the Noveo Network extension");

      // Promote: production takes the newest preview deploy of the same host as it is.
      if (input.promote) {
        if (!site || site.env !== "production") return "promote needs the production site (site: production).";
        const from = sitesMod.promoteSource(sites, site);
        if (!from || !deploy.canPromote(site.provider)) return `There's no ${t.label} preview deploy to promote. Publish to preview first, or publish production without promote.`;
        const answer = await requestPublish({ kind: "publish", target, projectName: proj.name, host: t.hostname(site.name, sitesMod.liveOf(site), "production"), update: true, env: "production", promote: sitesMod.ENV_LABEL[from.site.env] }, ctx.signal);
        if (answer === "decline") return "The person said not now. Don't promote again unless they ask.";
        const out = await deploy.promoteSite(proj.id, site.id, from.rec, { projectName: proj.name });
        return out ? `Promoted to production: ${out.url}` : failed(deployRun().error);
      }

      // The same check Publish runs first; a must fix stops it here.
      if (!t.liveSite) {
        const [{ runSecurityCheck }, { formatReport }] = await Promise.all([import("@/security"), import("@/security/report")]);
        const report = await runSecurityCheck({ signal: ctx.signal });
        if (report.findings.some((f) => f.level === "must")) return `Not published: the security check found problems to fix first.\n\n${formatReport(report)}`;
      }

      const siteEnv = site?.env ?? env ?? sitesMod.nextEnv(sites);
      const name = site?.name ?? (target === "vercel" && sites.some((s) => s.provider === "vercel") ? sites.find((s) => s.provider === "vercel")!.name : deploy.nameFor(target, proj.name) + (siteEnv === "production" ? "" : `-${siteEnv === "development" ? "dev" : siteEnv}`));
      const pick = t.liveSite ? input.folders ?? prefs.picks?.[target] ?? (await (await import("@/deploy/wordpress")).defaultFolders()) : undefined;
      if (t.liveSite && !pick?.length) return "There's no plugin or theme folder to push.";
      const last = site && sitesMod.liveOf(site);
      const answer = await requestPublish({ kind: "publish", target, projectName: proj.name, host: t.hostname(name, last, siteEnv), update: !!last, env: t.liveSite ? undefined : siteEnv, pick }, ctx.signal);
      if (answer === "decline") return "The person said not now. Don't publish again unless they ask.";

      if (!site) {
        await projectPrefs.patchSites(proj.id, (list) => {
          site = sitesMod.newSite({ provider: target, name, env: siteEnv, sites: list });
          return [...list, site];
        });
      }
      const out = await deploy.publishSite(proj.id, site!.id, { projectName: proj.name, pick });
      return out ? `Published to ${site!.env}: ${out.url}` : failed(deployRun().error);
    },
  };
}

function failed(err: { message: string; hint?: string; code?: string } | null) {
  if (err?.code === "drops") return `Not published: ${err.message} Ask the person to confirm it in Publish; don't work around it.`;
  return `The publish failed: ${err?.message ?? "unknown error"}${err?.hint ? ` (${err.hint})` : ""}`;
}
