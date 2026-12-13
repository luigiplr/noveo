# No Cloudflare Web Analytics beacon. On the Free plan Cloudflare injects its RUM script
# (static.cloudflareinsights.com/beacon.min.js) into proxied HTML by default, even with the
# zone's `rum` setting off. Noveo runs no third-party script, and the CSP refuses it. The only
# way to turn the injection off is to register the zone as a Web Analytics site and disable
# it ("opt in to opt out"): auto_install on with RUM disabled is the dashboard's "Disable".
# auto_install = false alone still injected (2026-12-13).
resource "cloudflare_web_analytics_site" "no_beacon" {
  for_each     = toset(local.domains)
  account_id   = var.account_id
  zone_tag     = cloudflare_zone.site[each.value].id
  auto_install = true
  enabled      = false
}
