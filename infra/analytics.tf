# Cloudflare Web Analytics on Noveo's own domains (noveo.dev and the ones that redirect to it):
# page views and load times, with no cookies and nothing that follows a visitor across sites.
# Cloudflare injects its beacon (static.cloudflareinsights.com/beacon.min.js) into proxied HTML;
# the CSP allows it (worker/headers.ts). Sites published on noveo.site aren't in local.domains,
# so they carry none, as the privacy page says.
resource "cloudflare_web_analytics_site" "beacon" {
  for_each     = toset(local.domains)
  account_id   = var.account_id
  zone_tag     = cloudflare_zone.site[each.value].id
  auto_install = true
  enabled      = true
}

# It was "no_beacon" while the beacon was off: the same sites, renamed in place.
moved {
  from = cloudflare_web_analytics_site.no_beacon
  to   = cloudflare_web_analytics_site.beacon
}
