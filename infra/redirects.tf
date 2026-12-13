# Every redirect domain (vøid.dev, v0id.build...) 301s to the primary one, path and query kept. A zone
# Single Redirect runs before Workers and their static assets, so these requests never
# invoke the Worker (worker/index.ts keeps a Host check only as a fallback).
locals {
  # The Location header is ASCII: an IDN primary goes out in punycode (browsers show it in Unicode).
  primary_ascii = lookup(var.ascii_hostnames, var.primary_domain, var.primary_domain)
}

resource "cloudflare_ruleset" "to_primary" {
  for_each    = var.primary_domain == "" ? toset([]) : toset(var.redirect_domains)
  zone_id     = cloudflare_zone.site[each.value].id
  name        = "Redirect to ${var.primary_domain}"
  description = "Every request on ${each.value} goes to ${var.primary_domain}."
  kind        = "zone"
  phase       = "http_request_dynamic_redirect"
  rules = [{
    ref         = "to_primary"
    description = "301 to https://${local.primary_ascii}, same path and query"
    expression  = "true"
    action      = "redirect"
    action_parameters = {
      from_value = {
        status_code           = 301
        preserve_query_string = true
        target_url = {
          expression = "concat(\"https://${local.primary_ascii}\", http.request.uri.path)"
        }
      }
    }
  }]
}
