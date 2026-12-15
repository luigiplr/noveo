# What Noveo needs on Cloudflare. The Worker's code and its static assets (the app and the
# Linux disk's pieces) are deployed by wrangler (pnpm deploy); Terraform owns everything
# around it: the zones, the Worker's domains and the redirects. There is no R2 bucket: the
# disk fits in Workers Static Assets (scripts/split-disk.mjs), which is free to serve.

# Domains registered through Cloudflare Registrar on this account (the primary one). The
# provider has no registration resource yet, so this runs the API through a script; it is
# idempotent and never buys a domain twice. Registration creates the domain's zone, which
# `terraform import` then brings under cloudflare_zone.site.
variable "register_domains" {
  description = "Domains to register through Cloudflare Registrar (charged to the account)."
  type        = list(string)
  default     = []
}

resource "terraform_data" "registration" {
  for_each = toset(var.register_domains)
  input    = each.value
  provisioner "local-exec" {
    command = "${path.module}/register-domain.sh ${var.account_id} ${each.value}"
  }
}

# Every domain we serve or redirect is a zone on this account. A domain registered
# elsewhere (vøid.dev, a redirect domain, at Vercel: Cloudflare Registrar has no IDNs) points its nameservers
# at the ones in the `nameservers` output.
locals {
  domains = compact(concat([var.primary_domain], var.redirect_domains))
}

resource "cloudflare_zone" "site" {
  for_each = toset(local.domains)
  account  = { id = var.account_id }
  name     = each.value
  type     = "full"
}

# The Worker answers on every domain. The primary serves the app; the others are sent to it
# by a Redirect Rule (redirects.tf) before the Worker or its assets see the request.
# Custom domains create the DNS records and certificates.
resource "cloudflare_workers_custom_domain" "site" {
  for_each   = toset(local.domains)
  account_id = var.account_id
  zone_id    = cloudflare_zone.site[each.value].id
  # Zones keep an IDN in Unicode, but the custom-domain API wants its ASCII (punycode) form
  # ("dns create returned unexpected record name" otherwise).
  hostname = lookup(var.ascii_hostnames, each.value, each.value)
  service  = var.worker_name
}

resource "cloudflare_workers_custom_domain" "github" {
  count      = var.primary_domain == "" ? 0 : 1
  account_id = var.account_id
  zone_id    = cloudflare_zone.site[var.primary_domain].id
  # gh.noveo.dev/owner/repo opens that repository in the app (worker/githubOpen.ts).
  hostname = "gh.${lookup(var.ascii_hostnames, var.primary_domain, var.primary_domain)}"
  service  = var.worker_name
}

resource "cloudflare_zone_setting" "https_only" {
  for_each   = toset(local.domains)
  zone_id    = cloudflare_zone.site[each.value].id
  setting_id = "always_use_https"
  value      = "on"
}
