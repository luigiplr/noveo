# The package hub: the R2 bucket the indexer (worker/hub/) writes the index to, served at
# hub.noveo.dev, and the indexer's Cron Trigger. The indexer's code is deployed by wrangler
# (worker/hub/wrangler.jsonc); deploy it once before applying, as the trigger names it.
# Not applied yet.

variable "hub_host" {
  description = "Where the package index is served (an R2 custom domain under the primary zone). Empty: no hub."
  type        = string
  default     = "hub.noveo.dev"
}

resource "cloudflare_r2_bucket" "hub" {
  account_id = var.account_id
  name       = "noveo-hub"
  location   = "WEUR"
}

resource "cloudflare_r2_custom_domain" "hub" {
  count       = var.hub_host != "" && var.primary_domain != "" ? 1 : 0
  account_id  = var.account_id
  bucket_name = cloudflare_r2_bucket.hub.name
  domain      = var.hub_host
  zone_id     = cloudflare_zone.site[var.primary_domain].id
  enabled     = true
  min_tls     = "1.2"
}

# The tab (noveo.dev) and the public pages read the index across origins.
resource "cloudflare_r2_bucket_cors" "hub" {
  account_id  = var.account_id
  bucket_name = cloudflare_r2_bucket.hub.name
  rules = [{
    allowed = {
      methods = ["GET", "HEAD"]
      origins = ["https://noveo.dev", "http://localhost:5173", "http://127.0.0.1:5173"]
    }
    max_age_seconds = 3600
  }]
}

resource "cloudflare_workers_cron_trigger" "hub_indexer" {
  account_id  = var.account_id
  script_name = "noveo-hub-indexer"
  schedules   = [{ cron = "*/30 * * * *" }]
}

# The extension sandbox's origin (public/ext-sandbox.html, src/ext/host.ts sandboxUrl): a
# registrable domain of its own, so nothing an extension runs shares a site with noveo.dev.
# Serve that one page there (a Worker or static assets) with
#   Content-Security-Policy: frame-ancestors https://noveo.dev; script-src 'unsafe-inline' blob:; connect-src https:
# and set VITE_EXT_SANDBOX_URL at build time. Not set up yet: choose the domain first.
