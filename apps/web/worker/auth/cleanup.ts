// Anonymous accounts nobody uses any more (./options.ts): once every session of one has expired
// (a week after the browser last came back), it is deleted with its sessions. Runs on the Worker's
// cron (wrangler.jsonc triggers), a batch at a time, through Better Auth's adapter so dates and the
// isAnonymous flag are read the way it wrote them.
import { authFor, type AccountsEnv } from "./index";

const BATCH = 200;
const DAY = 24 * 60 * 60 * 1000;

export async function dropIdleAnonymous(env: AccountsEnv): Promise<number> {
  const auth = authFor(new Request(`https://${env.PRIMARY_HOST ?? "noveo.dev"}/`), env);
  if (!auth) return 0;
  const ctx = await auth.$context;
  const users = await ctx.adapter.findMany<{ id: string }>({
    model: "user",
    // A day old at least: a brand-new one may not have its session written yet.
    where: [{ field: "isAnonymous", value: true }, { field: "createdAt", operator: "lt", value: new Date(Date.now() - DAY) }],
    limit: BATCH,
  });
  let dropped = 0;
  for (const u of users) {
    const live = await ctx.internalAdapter.listSessions(u.id, { onlyActiveSessions: true });
    if (live.length) continue;
    await ctx.internalAdapter.deleteUserSessions(u.id);
    await ctx.internalAdapter.deleteUser(u.id);
    dropped++;
  }
  return dropped;
}

/**
 * Sign-in's request counters (Better Auth's rateLimit table, ./options.ts): each row is keyed by
 * an IP address and a path, and no window is longer than a minute, so a row an hour old counts
 * nothing. Gone on the next hourly run, so an address is kept two hours at most (/privacy says so).
 */
export async function dropStaleRateLimits(env: AccountsEnv): Promise<number> {
  const auth = authFor(new Request(`https://${env.PRIMARY_HOST ?? "noveo.dev"}/`), env);
  if (!auth) return 0;
  const ctx = await auth.$context;
  return ctx.adapter.deleteMany({ model: "rateLimit", where: [{ field: "lastRequest", operator: "lt", value: Date.now() - HOUR }] });
}

const HOUR = 60 * 60 * 1000;
