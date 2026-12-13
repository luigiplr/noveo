# Every redirect domain (vøid.dev...) 301s to the primary one, path and query kept. A zone
# Single Redirect runs before Workers and their static assets, so these requests never
# invoke the Worker (worker/index.ts keeps a Host check only as a fallback).
resource "cloudflare_ruleset" "to_primary" {
  for_each    = var.primary_domain == "" ? toset([]) : toset(var.redirect_domains)
  zone_id     = cloudflare_zone.site[each.value].id
  name        = "Redirect to ${var.primary_domain}"
  description = "Every request on ${each.value} goes to ${var.primary_domain}."
  kind        = "zone"
  phase       = "http_request_dynamic_redirect"
  rules = [{
    ref         = "to_primary"
    description = "301 to https://${var.primary_domain}, same path and query"
    expression  = "true"
    action      = "redirect"
    action_parameters = {
      from_value = {
        status_code           = 301
        preserve_query_string = true
        target_url = {
          expression = "concat(\"https://${var.primary_domain}\", http.request.uri.path)"
        }
      }
    }
  }]
}
