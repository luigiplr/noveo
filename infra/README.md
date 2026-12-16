# Infrastructure

Terraform owns the Cloudflare side of Noveo: the zones, the Worker's custom domains, the
redirect from the other domains to the primary one (`redirects.tf`) and the asset host
(`assets.tf`). wrangler deploys the Worker's code and its static assets (`pnpm deploy`), after
uploading the large files to the asset host.

```sh
cp terraform.tfvars.example terraform.tfvars   # your account id and domains (not committed)
source .env.cloudflare                           # exports CLOUDFLARE_API_TOKEN (gitignored; or export it yourself)
terraform init
terraform apply
terraform output nameservers                     # set these at your registrar for domains registered elsewhere
```

The Worker must exist before its custom domains: deploy once with `pnpm deploy`, then apply.

`posthog.tf` owns the personal PostHog projects for Noveo and AI Accounts. Export
`POSTHOG_API_KEY` from 1Password Personal, item `PostHog Terraform (personal projects)`, before
`terraform apply`. Each project has its own public `phc_` ingestion key in `personal_posthog`;
`apps/web/src/posthog.ts` and AI Accounts' `site/public/analytics.js` use them. Terraform disables
replay, heatmaps and surveys and enables cookieless analytics for both.

`bing.tf` adds the primary site to Bing Webmaster Tools, proves ownership with a DNS-only CNAME
and submits `/sitemap.xml`. Set `bing_webmaster = true` in `terraform.tfvars` and put the account's
key in `BING_WEBMASTER_API_KEY` before running `terraform init` and `terraform apply`; it stays in
the environment, never in Terraform files. The default is off, so another installation needs no
Bing account. IndexNow is separate: `apps/web/src/indexNow.ts` holds the public key and Ailio's
shared `ailio-indexnow` Worker submits new or changed sitemap URLs.

`google.tf` keeps the TXT record that proves the primary domain to Google Search Console. Add the
Domain property once in Search Console, which shows the token, and set `google_site_verification`
in `terraform.tfvars`; left empty, there's no record.

`mail.tf` is the mail that arrives for the primary domain (hello@, webmaster@, postmaster@…).
`email_routing = true` adopts Cloudflare Email Routing, whose rules stay in the dashboard;
`google_workspace_mail = true` points the domain at a Google Workspace account instead, with its
verification token and DKIM key in `google_workspace_verification` and `google_workspace_dkim`.
The file's header gives the order for moving from one to the other without bouncing mail. Both
manage the domain's DMARC policy (`p=reject`); with both off there are no mail records. The
Worker's own sign-in mail goes through Cloudflare Email Sending, which this doesn't touch.

`assets.tf` is the asset host: the R2 bucket `noveo-assets` on `assets.noveo.dev`, a Cache Rule
that keeps everything there at the edge for a year (and never a miss), and a response header
rule for CORS and `Cross-Origin-Resource-Policy: cross-origin`, which the cross-origin isolated
app needs. The Linux disk's pieces, the packed CLI harnesses and the Wasm over 25 MiB live
there; `pnpm deploy` uploads what's missing before the Worker (`apps/web/scripts/upload-assets.mjs`).
Its token needs R2 edit and the zone's Cache Rules and Transform Rules edit. A zone has one
ruleset per phase: if `noveo.dev` already has cache or response header rules from the
dashboard, `terraform import` that ruleset into `cloudflare_ruleset.assets_cache[0]` or
`cloudflare_ruleset.assets_headers[0]` and add its rules to the file first. Apply it before
the first deploy that needs it: the upload checks the host and stops if it doesn't answer.

`security.tf` keeps bots off what costs money, within the Free plan: on `noveo.dev`, scanners
probing for PHP, WordPress admin and dotfiles are blocked, calls to the API, `/turn` and
`/mcp/` that send no User-Agent are blocked, AI crawlers are blocked everywhere but the
marketing pages (as `apps/web/app/robots.ts` asks), and one rate limiting rule allows 120 of those calls
per IP in 10 s (publishing's file uploads, `/api/sites/blobs/`, are left out); on the sites
domain, 400 requests per IP in 10 s. Both zones run the Free Managed Ruleset. Bot Fight Mode
stays off: it can't be skipped for a path on Free, and would challenge Stripe's webhooks, MCP
clients and the Relay. The token needs Zone WAF edit for these.

`turn.tf` makes the Cloudflare Realtime TURN key that shared sessions fall back to, with
`turn-key.sh`: Cloudflare returns a key's token only when it is created, so the script creates the
key and puts its id and token on the Worker as secrets in one step (through wrangler, so the token
in the environment needs Workers Scripts edit as well as Calls edit). Bump `turn_key_rotation` to
replace the key.
State is local (`terraform.tfstate`, not committed); move it to a remote backend for a team.

## Pro: accounts, hosting and credits

Free never needs any of this. Pro's pieces, and what each needs before `ACCOUNTS_LIVE` (sign-in) and `PRO_LIVE` (plan, hosting, credits; also the Worker var `PRO_LIVE`) in
`src/account/session.ts` turns on:

- **Accounts** (`accounts.tf`, `worker/auth`): D1 `noveo-accounts`, schema in `migrations/`
  (`node scripts/auth-schema.mjs migrations/000N_….sql` writes Better Auth's next diff;
  `wrangler d1 migrations apply noveo-accounts --remote`). Worker secrets: `BETTER_AUTH_SECRET`,
  `GITHUB_CLIENT_ID`/`_SECRET` (callback `https://noveo.dev/api/auth/callback/github`),
  `GOOGLE_CLIENT_ID`/`_SECRET` (callback `…/callback/google`), and optionally `EMAIL_FROM`. Stripe's three secrets (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRO_PRICE`) come from `node scripts/stripe-setup.mjs`, which makes the Pro price and the webhook and puts them in with wrangler (run it with `STRIPE_SECRET_KEY=$(pbpaste)` after copying the key, so it's never typed into a log) (the sign-in email goes out through Cloudflare Email Sending, the `EMAIL` binding; noveo.dev is onboarded in the dashboard).
- **Hosting** (`hosting.tf`, `worker/sites`, `sites/`): KV `noveo-sites`, R2 `noveo-sites`, the
  `sites_domain` zone with its wildcard route to the `noveo-sites` Worker
  (`wrangler deploy -c apps/sites/wrangler.jsonc`). Server sites need Workers for Platforms on the
  account: `sites_platform = true`, the `dispatch_namespaces` binding in `apps/sites/wrangler.jsonc`, and
  `SITES_API_TOKEN` (Workers Scripts edit) on the noveo Worker. Put the domain on the Public Suffix List.
  A free account's first publish of a new site passes Turnstile (`turnstile.tf`; the Terraform token
  needs Turnstile Sites edit): `TURNSTILE_SITE_KEY` in `wrangler.jsonc` vars and the secret
  `TURNSTILE_SECRET` on the noveo Worker. The hourly cleanup (`worker/sites/sweep.ts`) needs
  migration `0006_site_cleanup.sql` applied.
- **Credits** (`credits.tf`, `worker/credits`): the `noveo` AI Gateway with zero data retention
  (`zdr`), and logs, Logpush and cache off. ZDR covers only Unified Billing, so no provider keys
  go in the gateway: load AI Gateway credits on the account instead (Cloudflare adds 5% to each
  purchase), and check each model is marked ZDR in the model catalog. `AI_GATEWAY_TOKEN`
  (AI Gateway Run) goes on the Worker.
- **Billing** (`worker/billing`): `STRIPE_SECRET_KEY`, `STRIPE_PRO_PRICE` (the $20/month price) and
  `STRIPE_WEBHOOK_SECRET` for the endpoint `https://noveo.dev/api/auth/stripe/webhook`
  (events: `checkout.session.completed`, `invoice.paid`, `customer.subscription.*`).
