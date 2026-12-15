# Infrastructure

Terraform owns the Cloudflare side of Noveo: the zones, the Worker's custom domains and the
redirect from the other domains to the primary one (`redirects.tf`). wrangler deploys the
Worker's code and its static assets, the Linux disk's pieces included (`pnpm deploy`).

```sh
cp terraform.tfvars.example terraform.tfvars   # your account id and domains (not committed)
source .env.cloudflare                           # the noveo-terraform-v2 token (gitignored; or export CLOUDFLARE_API_TOKEN yourself)
terraform init
terraform apply
terraform output nameservers                     # set these at your registrar for domains registered elsewhere
```

The Worker must exist before its custom domains: deploy once with `pnpm deploy`, then apply.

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
