// Real sign-ins, against the real providers. Opt-in, and never part of a plain `pnpm e2e`:
//
//   E2E_LIVE=github,vercel pnpm e2e live            (or E2E_LIVE=all)
//
// For each provider named, either:
//   - a token: E2E_<PROVIDER>_TOKEN (E2E_GITHUB_TOKEN, E2E_VERCEL_TOKEN…) is saved the way the
//     app's paste form saves it (an account-owned Cloudflare token also takes
//     E2E_CLOUDFLARE_ACCOUNT_ID, as the form's account field does). Keep tokens in 1Password and pass them with
//     `op run --env-file=… -- pnpm e2e live`, never in a file in the repo.
//   - or you: in a headed run (E2E_HEADED=1) without a token, the test opens where that sign-in
//     lives and waits up to five minutes while you sign in in the window, as a visitor would.
// Then one real, read-only call with the stored token proves the account (e2e/inPage/accounts.ts),
// and the sign-in is forgotten again unless E2E_LIVE_KEEP=1 (it stays in .e2e-profile, which is
// gitignored). An account that was already signed in before the test is checked and kept.
// Traces are off here: they would record the token.
import type { Page } from "@playwright/test";
import { test, expect, allowIssue } from "./fixtures";
import type { Live } from "./inPage/accounts";

/** `bridge`: its API refuses browser tabs, so the app reaches it through the extension or a paired Relay. */
const PROVIDERS: Record<Live, { label: string; open: (app: Page) => Promise<string>; bridge?: boolean }> = {
  github: { label: "GitHub", open: (app) => settings(app, /GitHub/) },
  vercel: { label: "Vercel", open: (app) => publish(app, "Vercel") },
  cloudflare: { label: "Cloudflare", open: (app) => publish(app, "Cloudflare"), bridge: true },
  railway: { label: "Railway", open: (app) => publish(app, "Railway") },
  supabase: { label: "Supabase", open: (app) => settings(app, /^Backend$/) },
  neon: { label: "Neon", open: (app) => settings(app, /^Backend$/), bridge: true },
  exa: { label: "Exa", open: (app) => settings(app, /^Agent$/, "web search") },
  tavily: { label: "Tavily", open: (app) => settings(app, /^Agent$/, "web search") },
};

const wanted = (process.env.E2E_LIVE ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
const chosen = (wanted.includes("all") ? Object.keys(PROVIDERS) : wanted) as Live[];
for (const p of chosen) if (!(p in PROVIDERS)) throw new Error(`E2E_LIVE: no provider "${p}"; one of ${Object.keys(PROVIDERS).join(", ")}, or all`);

test.use({ trace: "off" });
const RUN = Date.now();

/** The in-page helpers (e2e/inPage/accounts.ts), served by the dev server. */
async function inPage<R>(app: Page, op: "account" | "paste" | "forget" | "reach", p: Live, token?: string, extra?: string): Promise<R> {
  const r: unknown = await app.evaluate(async ([o, id, t, x, v]) => {
    // ?v: this run's copy, even when the dev server's watcher missed an edit to it.
    const url = `/e2e/inPage/accounts.ts?v=${v}`;
    const m = (await import(/* @vite-ignore */ url)) as Record<string, (p: string, t?: string, x?: string) => Promise<unknown>>;
    return m[o](id, t ?? undefined, x ?? undefined);
  }, [op, p, token ?? null, extra ?? null, RUN] as const);
  return r as R;
}

async function settings(app: Page, tab: RegExp, part?: string) {
  await app.getByRole("button", { name: "Settings", exact: true }).click();
  const dialog = app.getByRole("dialog", { name: "Settings" });
  await dialog.getByRole("tablist", { name: "Settings" }).getByRole("tab", { name: tab }).click();
  return `Settings → ${tab.source.replace(/[\^$]/g, "")}${part ? ` → ${part}` : ""}`;
}
async function publish(app: Page, target: string) {
  await app.getByRole("button", { name: "Publish", exact: true }).click();
  const dialog = app.getByRole("dialog", { name: /Where should/ });
  await dialog.getByRole("radiogroup", { name: "Where it goes" }).getByRole("radio", { name: new RegExp(`^${target}`) }).click();
  await dialog.getByRole("button", { name: "Continue", exact: true }).click();
  return `Publish → ${target} → Continue`;
}

for (const p of chosen) {
  const { label, open, bridge } = PROVIDERS[p];
  test(`${label}: a real sign-in, checked with a real call`, async ({ app }) => {
    test.setTimeout(420_000);
    const token = process.env[`E2E_${p.toUpperCase()}_TOKEN`]?.trim();
    if (bridge) {
      test.skip(!(await inPage<boolean>(app, "reach", p)), `${label}'s API refuses browser tabs: run the Noveo Relay (or install the extension) and this pairs with it`);
      // The tab's own try comes first (src/net.ts), and the browser logs its CORS refusal.
      allowIssue(/CORS policy|net::ERR_FAILED/);
    }
    // Not caught: a stored token the provider refuses, or a broken import, should fail here.
    const before = await inPage<string | null>(app, "account", p);
    try {
      if (before) {
        console.info(`  ${label}: already signed in as ${before}; checking it and keeping it.`);
      } else if (token) {
        // An account-owned Cloudflare token (cfat_…) verifies against its account: E2E_CLOUDFLARE_ACCOUNT_ID.
        await inPage(app, "paste", p, token, process.env[`E2E_${p.toUpperCase()}_ACCOUNT_ID`]?.trim());
      } else {
        test.skip(!process.env.E2E_HEADED, `no E2E_${p.toUpperCase()}_TOKEN, and signing in by hand needs a headed run (E2E_HEADED=1)`);
        const where = await open(app);
        console.info(`\n  ${label}: sign in in the browser window (${where}). Waiting up to 5 minutes…`);
        await expect.poll(() => inPage<string | null>(app, "account", p).catch(() => null), { timeout: 300_000, intervals: [3_000] }).not.toBeNull();
        await app.keyboard.press("Escape");
      }
      const who = await inPage<string | null>(app, "account", p);
      expect(who, `${label} has no account after signing in`).toBeTruthy();
      console.info(`  ${label}: signed in as ${who}`);
    } finally {
      if (!before && !process.env.E2E_LIVE_KEEP) await inPage(app, "forget", p).catch(() => {});
    }
  });
}
