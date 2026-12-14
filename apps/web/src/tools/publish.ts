// publish: the agent puts the open project live, after the person says yes on a card in the
// chat (src/deploy/approvals.ts). It only uses targets already connected in Publish; it never
// sees a token, and it can't connect an account, start a download or skip the security check.
import type { HostTool } from "./types";

type Input = { target?: string; folders?: string[] };

export function publishTool(): HostTool {
  return {
    name: "publish",
    description:
      "Publishes the open project to a host the person already connected in Publish, or pushes a WordPress project's plugin and theme folders to its linked live site. The person must approve each call on a card in the chat; if they decline, don't call it again unless they ask. Leave `target` out to use the project's last target (Vercel for a Next.js or Expo app, the live site for WordPress). Next.js and Expo apps run the security check first: fix every must-fix it returns, then call again. `folders` (WordPress only): plugin or theme folders such as plugins/my-plugin; left out, the last choice or the project's own folder. Returns the live URL, or why it didn't publish.",
    idempotent: false,
    writes: true,
    inputSchema: {
      type: "object",
      properties: {
        target: { type: "string", description: "vercel, cloudflare, railway, noveo (Next.js), vercel (Expo), or wp-live (WordPress)." },
        folders: { type: "array", items: { type: "string" }, description: "WordPress only: the folders to push, like plugins/my-plugin or themes/my-theme." },
      },
    },
    async execute(raw, ctx) {
      const input = (raw ?? {}) as Input;
      const [{ openProject, targetOf, targetsFor, targetConnected }, { projectPrefs }, { deployRun }, deploy, { requestPublish }] = await Promise.all([
        import("@/deploy/targets"), import("@/deploy/store"), import("@/deploy/state"), import("@/deploy"), import("@/deploy/approvals"),
      ]);
      const proj = openProject();
      if (!proj.id) return "No project is open.";
      // Downloads stay a click in Publish: only targets that put the project somewhere.
      const offered = targetsFor(proj.kind).filter((id) => targetOf(id).host);
      if (!offered.length) return `A ${proj.kind} project can't be published from here yet. The person can download it from Publish.`;
      const prefs = await projectPrefs.get(proj.id);
      const fallback = proj.kind === "wordpress" ? "wp-live" : offered.includes("vercel") ? "vercel" : offered[0]!;
      const target = input.target ?? (prefs.target && offered.includes(prefs.target) ? prefs.target : fallback);
      if (!offered.includes(target)) return `${target} isn't offered for this project. Choose one of: ${offered.join(", ")}.`;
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

      // The same check Publish runs first; a must fix stops it here.
      if (!t.liveSite) {
        const [{ runSecurityCheck }, { formatReport }] = await Promise.all([import("@/security"), import("@/security/report")]);
        const report = await runSecurityCheck({ signal: ctx.signal });
        if (report.findings.some((f) => f.level === "must")) return `Not published: the security check found problems to fix first.\n\n${formatReport(report)}`;
      }

      const name = prefs.names[target] ?? deploy.nameFor(target, proj.name);
      const pick = t.liveSite ? input.folders ?? prefs.picks?.[target] ?? (await (await import("@/deploy/wordpress")).defaultFolders()) : undefined;
      if (t.liveSite && !pick?.length) return "There's no plugin or theme folder to push.";
      const answer = await requestPublish({ kind: "publish", target, projectName: proj.name, host: t.hostname(name, prefs.last[target]), update: !!prefs.last[target], pick }, ctx.signal);
      if (answer === "decline") return "The person said not now. Don't publish again unless they ask.";

      const out = await deploy.runDeploy(target, { projectId: proj.id, projectName: proj.name, name, pick });
      if (out) return `Published: ${out.url}`;
      const err = deployRun().error;
      return `The publish failed: ${err?.message ?? "unknown error"}${err?.hint ? ` (${err.hint})` : ""}`;
    },
  };
}
