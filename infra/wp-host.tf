# wp.noveo.dev: the WordPress host (apps/wp-host). A second Worker, static files only, named in
# apps/wp-host/wrangler.jsonc and deployed by scripts/deploy.mjs. It is its own origin so its
# GPL program (WordPress Playground's packages) stays apart from Noveo's, and so each project's
# site lives in that origin's storage. The Worker must exist (one deploy) before this applies.
resource "cloudflare_workers_custom_domain" "wp_host" {
  count      = var.primary_domain == "" ? 0 : 1
  account_id = var.account_id
  zone_id    = cloudflare_zone.site[var.primary_domain].id
  hostname   = "wp.${lookup(var.ascii_hostnames, var.primary_domain, var.primary_domain)}"
  service    = "noveo-wp"
}
