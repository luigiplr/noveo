// After a site goes live: does it answer? A GET of its address, through the browser's fetch (and
// the Relay when the site sends no CORS headers); without either, an opaque request still says
// whether anything answers, just not with what. A 5xx doesn't fail the publish: the card shows it,
// with Roll back and a way to hand it to the agent.
import { fixtureMode } from "./state";
import type { DeployContext, DeployRecord } from "./types";

export type Health = NonNullable<DeployRecord["health"]>;

export async function checkLive(ctx: DeployContext, url: string): Promise<Health> {
  if (fixtureMode()) { ctx.log("The site answers (200).", "ok"); return { ok: true, status: 200 }; }
  ctx.progress("Checking the site", null);
  const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(20_000)]);
  try {
    const r = await ctx.net(url, { method: "GET", redirect: "follow", cache: "no-store", credentials: "omit", signal });
    const ok = r.status < 500;
    ctx.log(ok ? `The site answers (${r.status}).` : `The site answers ${r.status}. Check its logs, or roll back.`, ok ? "ok" : "warn");
    return { ok, status: r.status };
  } catch {
    if (ctx.signal.aborted) throw new Error("Cancelled.");
    try {
      await fetch(url, { mode: "no-cors", cache: "no-store", credentials: "omit", signal });
      ctx.log("The site answers.", "ok");
      return { ok: true };
    } catch {
      ctx.log("The site didn't answer yet. It can take a minute to reach every region.", "warn");
      return { ok: false, note: "No answer yet" };
    }
  }
}
