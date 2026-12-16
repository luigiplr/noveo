# noveo.dev in Google Search Console, as a Domain property proved by a TXT record at the apex.
# Google has no API to add a property without a Google sign-in, so the property itself is
# added once in Search Console (search.google.com/search-console, Add property › Domain),
# which shows the token; this file keeps the record. Leave google_site_verification empty
# and another installation makes no record.

resource "cloudflare_dns_record" "google_verify" {
  count   = var.google_site_verification != "" && var.primary_domain != "" ? 1 : 0
  zone_id = cloudflare_zone.site[var.primary_domain].id
  name    = var.primary_domain
  type    = "TXT"
  content = "\"google-site-verification=${var.google_site_verification}\""
  ttl     = 3600
}
