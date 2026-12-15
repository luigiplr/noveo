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

export type PlanEnv = { FREE_HOSTING?: string; SITES_PER_USER?: string };

const MB = 1024 * 1024;

/** The plan for an account that is (or isn't) Pro, or null when it can't host here: not Pro, and the free tier is off. */
export function planFor(env: PlanEnv, pro: boolean): HostingPlan | null {
  if (pro) return { pro: true, sites: Number(env.SITES_PER_USER ?? 10), siteBytes: 500 * MB, publishesPerDay: Infinity, uploadsPerDay: Infinity, badge: false };
  return env.FREE_HOSTING === "1" ? { pro: false, sites: 3, siteBytes: 100 * MB, publishesPerDay: 50, uploadsPerDay: 5000, badge: true } : null;
}
