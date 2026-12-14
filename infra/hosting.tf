# Noveo hosting (Pro): published sites at <name>.<sites_domain>. Never on the primary domain, so
# a site can't read noveo.dev's cookies; submit the domain to the Public Suffix List too, so
# sites can't share cookies with each other.
#
#   static  files in R2 (noveo-sites, by content hash) and a pointer per site in KV
#   worker  sites with server code run as their own Worker in a Workers for Platforms namespace
#           (a paid add-on, on the account since 2026-12-14). The namespace noveo-sites was made
#           with wrangler (dispatch-namespace create): this config's token has no Workers for
#           Platforms permission. sites_platform stays false so Terraform doesn't make a second;
#           to manage it here, add the permission and `terraform import` it.
#
# The dispatch Worker (apps/sites/worker.ts, wrangler deploy -c apps/sites/wrangler.jsonc) answers the
# whole domain. The noveo.dev Worker writes to the same KV and R2 (worker/sites/api.ts); for
# server sites it also needs SITES_API_TOKEN, an API token with Workers Scripts edit on this
# account (wrangler secret put SITES_API_TOKEN).

variable "sites_domain" {
  description = "Where published sites live, e.g. noveo.site. Empty: no hosting zone yet."
  type        = string
  default     = ""
}

variable "sites_platform" {
  description = "Workers for Platforms is enabled on the account (server sites)."
  type        = bool
  default     = false
}

resource "cloudflare_workers_kv_namespace" "sites" {
  account_id = var.account_id
  title      = "noveo-sites"
}

resource "cloudflare_r2_bucket" "sites" {
  account_id = var.account_id
  name       = "noveo-sites"
}

resource "cloudflare_workers_for_platforms_dispatch_namespace" "sites" {
  count      = var.sites_platform ? 1 : 0
  account_id = var.account_id
  name       = "noveo-sites"
}

resource "cloudflare_zone" "sites" {
  count   = var.sites_domain == "" ? 0 : 1
  account = { id = var.account_id }
  name    = var.sites_domain
  type    = "full"
}

# Every name resolves (proxied, to the Worker); the apex redirects to noveo.dev from the Worker.
resource "cloudflare_dns_record" "sites_wildcard" {
  count   = var.sites_domain == "" ? 0 : 1
  zone_id = cloudflare_zone.sites[0].id
  name    = "*.${var.sites_domain}"
  type    = "AAAA"
  content = "100::"
  proxied = true
  ttl     = 1
}

resource "cloudflare_dns_record" "sites_apex" {
  count   = var.sites_domain == "" ? 0 : 1
  zone_id = cloudflare_zone.sites[0].id
  name    = var.sites_domain
  type    = "AAAA"
  content = "100::"
  proxied = true
  ttl     = 1
}

resource "cloudflare_workers_route" "sites" {
  for_each = var.sites_domain == "" ? toset([]) : toset(["*.${var.sites_domain}/*", "${var.sites_domain}/*"])
  zone_id  = cloudflare_zone.sites[0].id
  pattern  = each.value
  script   = "noveo-sites"
}

resource "cloudflare_zone_setting" "sites_https_only" {
  count      = var.sites_domain == "" ? 0 : 1
  zone_id    = cloudflare_zone.sites[0].id
  setting_id = "always_use_https"
  value      = "on"
}

output "sites_kv_id" {
  description = "wrangler.jsonc and apps/sites/wrangler.jsonc kv_namespaces (binding SITES_KV)."
  value       = cloudflare_workers_kv_namespace.sites.id
}
