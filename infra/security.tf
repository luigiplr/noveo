# Keeping bots off what costs money, on the Free plan (5 custom rules, 1 rate limiting rule per
# zone, the Free Managed Ruleset). The Worker keeps its own limits behind these: Better Auth counts
# sign-in codes and anonymous sign-ins in D1 (worker/auth/options.ts), /turn has a Workers rate
# limit (wrangler.jsonc TURN_LIMIT), free hosting has daily caps and Turnstile on a new site
# (worker/sites). These rules stop floods and scanners before they reach the Worker at all, and
# keep AI crawlers to the marketing pages.
#
# Bot Fight Mode stays off on purpose: on Free it challenges every automated request and can't be
# skipped for a path, so it would break Stripe's webhooks (/api/auth/stripe/webhook), MCP clients
# (/mcp/skills), the paired Relay and the CLIs in the tab that call noveo.dev.
#
# The token needs Zone WAF edit for these (the custom rules, the rate limiting rule and the
# managed ruleset). A zone has one ruleset per phase: if one was made in the dashboard,
# `terraform import` it here first (see infra/README.md).

locals {
  # The Free Managed Ruleset: Cloudflare's high-impact, widely exploited vulnerability rules.
  free_managed_ruleset = "77454fe2d30c4220b5701f6fdfb893ba"
  # Paths noveo.dev never serves that scanners probe for: PHP, WordPress's admin and login (the
  # WordPress host is wp.noveo.dev, left alone), and dotfiles with secrets in them.
  scanner_paths = join(" or ", [
    "ends_with(http.request.uri.path, \".php\")",
    "starts_with(http.request.uri.path, \"/wp-\")",
    "starts_with(http.request.uri.path, \"/.env\")",
    "starts_with(http.request.uri.path, \"/.git\")",
    "starts_with(http.request.uri.path, \"/.aws\")",
    "starts_with(http.request.uri.path, \"/.ssh\")",
    "starts_with(http.request.uri.path, \"/cgi-bin\")",
  ])
  # AI crawlers may read the marketing pages and nothing else (apps/web/app/robots.ts asks the
  # same; this is for those that ignore it): Cloudflare's verified AI categories, and by name the
  # crawlers known to scrape regardless. marketing_paths matches robots.ts MARKETING: keep them in step.
  ai_crawler = join(" or ", [
    "cf.verified_bot_category eq \"AI Crawler\"",
    "cf.verified_bot_category eq \"AI Assistant\"",
    "cf.verified_bot_category eq \"AI Search\"",
    "lower(http.user_agent) contains \"bytespider\"",
    "lower(http.user_agent) contains \"ccbot\"",
    "lower(http.user_agent) contains \"gptbot\"",
    "lower(http.user_agent) contains \"claudebot\"",
    "lower(http.user_agent) contains \"perplexitybot\"",
    "lower(http.user_agent) contains \"meta-externalagent\"",
    "lower(http.user_agent) contains \"diffbot\"",
  ])
  marketing_paths = join(" or ", [
    "http.request.uri.path eq \"/\"",
    "starts_with(http.request.uri.path, \"/build/\")",
    "starts_with(http.request.uri.path, \"/plugins\")",
    "starts_with(http.request.uri.path, \"/templates/\")",
    "http.request.uri.path in {\"/agents\" \"/privacy\" \"/terms\" \"/robots.txt\" \"/sitemap.xml\" \"/llms.txt\" \"/llms-full.txt\" \"/llm.txt\"}",
    "starts_with(http.request.uri.path, \"/opengraph-image\")",
    # What the pages load: their scripts and styles, the icon, the manifest.
    "starts_with(http.request.uri.path, \"/_next/\")",
    "starts_with(http.request.uri.path, \"/noveo-mark\")",
    "http.request.uri.path eq \"/manifest.webmanifest\"",
  ])
  # What the Worker answers that costs something: sign-in and its emails, hosting, credits and
  # the AI proxy, TURN credentials, the skills MCP. A file upload while publishing
  # (/api/sites/blobs/) is left out: a publish sends up to six at once and a big site has
  # hundreds; those need an account and have their own daily cap.
  costly_paths = join(" or ", [
    "(starts_with(http.request.uri.path, \"/api/\") and not starts_with(http.request.uri.path, \"/api/sites/blobs/\"))",
    "http.request.uri.path eq \"/turn\"",
    "starts_with(http.request.uri.path, \"/mcp/\")",
  ])
}

resource "cloudflare_ruleset" "waf_custom" {
  count       = var.primary_domain != "" ? 1 : 0
  zone_id     = cloudflare_zone.site[var.primary_domain].id
  name        = "Custom rules"
  description = "WAF custom rules for ${var.primary_domain}."
  kind        = "zone"
  phase       = "http_request_firewall_custom"
  rules = [
    {
      ref         = "block_scanners"
      description = "Block scanners probing for PHP, WordPress admin and dotfiles on ${var.primary_domain}"
      expression  = "(http.host eq \"${var.primary_domain}\") and (${local.scanner_paths})"
      action      = "block"
    },
    {
      # Anywhere in the zone but noveo.dev's marketing pages: the app, invites, endpoints,
      # wp.noveo.dev and the asset host.
      ref         = "block_ai_crawlers"
      description = "Block AI crawlers everywhere but the marketing pages on ${var.primary_domain}"
      expression  = "(${local.ai_crawler}) and not ((http.host eq \"${var.primary_domain}\") and (${local.marketing_paths}))"
      action      = "block"
    },
    {
      # Every browser, CLI, MCP client and Stripe sends a User-Agent; a bare script often doesn't.
      ref         = "block_no_user_agent"
      description = "Block calls to the API, TURN and MCP that send no User-Agent"
      expression  = "(http.host eq \"${var.primary_domain}\") and (${local.costly_paths}) and (http.user_agent eq \"\")"
      action      = "block"
    },
  ]
}

# One rule on Free: per IP (and data centre), a 10 s window, blocked for 10 s. 120 in 10 s is far
# more than a person or the agent makes, with room for a few people behind one address (an office,
# a carrier's NAT); a flood stops at the edge.
resource "cloudflare_ruleset" "ratelimit" {
  count       = var.primary_domain != "" ? 1 : 0
  zone_id     = cloudflare_zone.site[var.primary_domain].id
  name        = "Rate limiting"
  description = "Rate limiting rules for ${var.primary_domain}."
  kind        = "zone"
  phase       = "http_ratelimit"
  rules = [{
    ref         = "ratelimit_costly"
    description = "At most 120 calls to the API, TURN and MCP per IP in 10 s"
    expression  = "(${local.costly_paths})"
    action      = "block"
    ratelimit = {
      characteristics     = ["cf.colo.id", "ip.src"]
      period              = 10
      requests_per_period = 120
      mitigation_timeout  = 10
    }
  }]
}

resource "cloudflare_ruleset" "waf_managed" {
  count       = var.primary_domain != "" ? 1 : 0
  zone_id     = cloudflare_zone.site[var.primary_domain].id
  name        = "Managed rules"
  description = "Managed WAF rules for ${var.primary_domain}."
  kind        = "zone"
  phase       = "http_request_firewall_managed"
  rules = [{
    ref               = "free_managed"
    description       = "Cloudflare Free Managed Ruleset"
    expression        = "true"
    action            = "execute"
    action_parameters = { id = local.free_managed_ruleset }
  }]
}

# Hosted sites (noveo.site): people's own pages, so no path is blocked. Only a flood: 400 requests
# per IP in 10 s, well past a page with a few hundred files, so one visitor can't run up the
# Worker's bill. And the managed ruleset.
resource "cloudflare_ruleset" "sites_ratelimit" {
  count       = var.sites_domain == "" ? 0 : 1
  zone_id     = cloudflare_zone.sites[0].id
  name        = "Rate limiting"
  description = "Rate limiting rules for ${var.sites_domain}."
  kind        = "zone"
  phase       = "http_ratelimit"
  rules = [{
    ref         = "ratelimit_flood"
    description = "At most 400 requests per IP in 10 s on hosted sites"
    expression  = "(starts_with(http.request.uri.path, \"/\"))"
    action      = "block"
    ratelimit = {
      characteristics     = ["cf.colo.id", "ip.src"]
      period              = 10
      requests_per_period = 400
      mitigation_timeout  = 10
    }
  }]
}

resource "cloudflare_ruleset" "sites_waf_managed" {
  count       = var.sites_domain == "" ? 0 : 1
  zone_id     = cloudflare_zone.sites[0].id
  name        = "Managed rules"
  description = "Managed WAF rules for ${var.sites_domain}."
  kind        = "zone"
  phase       = "http_request_firewall_managed"
  rules = [{
    ref               = "free_managed"
    description       = "Cloudflare Free Managed Ruleset"
    expression        = "true"
    action            = "execute"
    action_parameters = { id = local.free_managed_ruleset }
  }]
}
