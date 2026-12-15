# Turnstile on a free account's first publish of a new name.noveo.site (worker/sites/turnstile.ts):
# Publish shows this widget (src/components/factory/deploy/HumanCheck.tsx) and the Worker checks
# its token with the secret. Until the Worker has both, publishing works without the check.
#
# After apply, give the noveo Worker the two keys (the secret never goes in the repo):
#   terraform output -raw turnstile_secret | wrangler secret put TURNSTILE_SECRET --name noveo
#   the site key (terraform output turnstile_site_key) as TURNSTILE_SITE_KEY in apps/web/wrangler.jsonc vars
# The secret is in Terraform's state too, which stays local (README.md).

resource "cloudflare_turnstile_widget" "publish" {
  count      = var.primary_domain == "" ? 0 : 1
  account_id = var.account_id
  name       = "Noveo publish"
  domains    = [var.primary_domain]
  # Most people never see a challenge; Cloudflare asks for a click only when it's unsure.
  mode   = "managed"
  region = "world"
}

output "turnstile_site_key" {
  description = "apps/web/wrangler.jsonc vars TURNSTILE_SITE_KEY."
  value       = one(cloudflare_turnstile_widget.publish[*].sitekey)
}

output "turnstile_secret" {
  description = "The noveo Worker's secret TURNSTILE_SECRET (wrangler secret put)."
  value       = one(cloudflare_turnstile_widget.publish[*].secret)
  sensitive   = true
}
