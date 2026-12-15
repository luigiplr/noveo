// What hosting on noveo.site an account gets. Every signed-in account has the free tier (while
// the FREE_HOSTING var in wrangler.jsonc is on); Pro raises the limits and drops the badge.
// Pure, so scripts/hosting-plan.test.mjs loads it as is; ./api.ts asks billing whether it's Pro.

export type HostingPlan = {
  pro: boolean;
  /** Sites the account can have at once. */
  sites: number;
  /** One site's files, together. */
  siteBytes: number;
  /** Publishes a day (each static publish, promote, roll back or server upload). Infinity: no cap. */
  publishesPerDay: number;
  /** New files uploaded a day, so files can't pile up without being published. Infinity: no cap. */
  uploadsPerDay: number;
  /** Its pages carry a small "Made with Noveo" link (apps/sites/badge.ts). */
  badge: boolean;
};

/**
 * A free site nobody has published (or promoted, or rolled back) for this long comes down
 * (./sweep.ts). Its owner gets one email WARN_DAYS before. Pro sites never expire.
 */
export const INACTIVE_MONTHS = 6;
export const WARN_DAYS = 14;

export type PlanEnv = { FREE_HOSTING?: string; SITES_PER_USER?: string };

const MB = 1024 * 1024;

/** The plan for an account that is (or isn't) Pro, or null when it can't host here: not Pro, and the free tier is off. */
export function planFor(env: PlanEnv, pro: boolean): HostingPlan | null {
  if (pro) return { pro: true, sites: Number(env.SITES_PER_USER ?? 10), siteBytes: 500 * MB, publishesPerDay: Infinity, uploadsPerDay: Infinity, badge: false };
  return env.FREE_HOSTING === "1" ? { pro: false, sites: 3, siteBytes: 100 * MB, publishesPerDay: 50, uploadsPerDay: 5000, badge: true } : null;
}

const DAY = 86_400_000;

/** Calendar months later, in UTC (Jan 31 plus a month is Mar 3, which is fine here). */
const addMonths = (t: number, months: number) => {
  const d = new Date(t);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.getTime();
};

/** When a free site that last changed at `updatedAt` comes down: INACTIVE_MONTHS later, and never sooner than WARN_DAYS after its warning. */
export const expiresAt = (updatedAt: number, warnedAt: number | null) => Math.max(addMonths(updatedAt, INACTIVE_MONTHS), warnedAt === null ? 0 : warnedAt + WARN_DAYS * DAY);

/**
 * What happens to a free site now, from when it last changed (D1 site."updatedAt", moved by every
 * publish, promote and roll back) and when its owner was warned ("warnedAt", cleared by the next
 * publish). "warn": the one email goes now. "expire": it comes down. A site comes down no sooner
 * than WARN_DAYS after its warning, so a sweep that runs late still gives the full notice.
 */
export function siteFate(site: { updatedAt: number; warnedAt: number | null }, now: number): "keep" | "warn" | "expire" {
  const due = addMonths(site.updatedAt, INACTIVE_MONTHS);
  if (now < due - WARN_DAYS * DAY) return "keep";
  if (site.warnedAt === null || site.warnedAt < site.updatedAt) return "warn";
  return now >= expiresAt(site.updatedAt, site.warnedAt) ? "expire" : "keep";
}
