// End-to-end tests: the app in real Chrome against a running dev server, Linux booted in the tab.
//   pnpm dev:port            (in another shell: http://localhost:5173)
//   pnpm e2e                 (all specs, one at a time)    pnpm e2e boot   (one spec)
// It starts the WordPress host on :5280 itself when that isn't running.
// E2E_URL points it elsewhere; E2E_HEADED=1 shows the window. One worker on purpose: every spec
// shares one booted tab (e2e/fixtures.ts), and Linux in a tab is heavy.
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  // Real sign-ins (live.spec.ts) run only when asked for: E2E_LIVE=github,… pnpm e2e live.
  testIgnore: process.env.E2E_LIVE ? undefined : /live\.spec\.ts$/,
  outputDir: "../.e2e-results",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 300_000,
  expect: { timeout: 30_000 },
  reporter: [["list"]],
  use: { actionTimeout: 30_000, trace: "retain-on-failure", screenshot: "only-on-failure" },
  // The WordPress host (apps/wp-host) for the WordPress spec: started if it isn't up already.
  // Only for the default localhost run; E2E_URL elsewhere brings its own (src/wp/protocol hostOrigin).
  webServer: process.env.E2E_URL ? undefined : { command: "pnpm --filter @noveo/wp-host dev:port", url: "http://localhost:5280", reuseExistingServer: true, timeout: 120_000 },
});
