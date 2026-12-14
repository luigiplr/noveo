# The agent's docs (search_docs): one JSON file per source, named by its content's hash, in an R2
# bucket served at docs.noveo.dev. scripts/build-docs-index.mjs --publish uploads them gzipped
# (.json.gz, which Cloudflare caches by default; the tab unzips them with DecompressionStream)
# with `Cache-Control: public, max-age=31536000, immutable`, so repeat loads come from the edge.
# They stay out of the app's bundle and deploys; the app bundles only src/mcp/docs-manifest.json.
# Applied with a token that has R2 edit (see README).

variable "docs_host" {
  description = "Where the agent's docs files are served (an R2 custom domain under the primary zone). Empty: none."
  type        = string
  default     = "docs.noveo.dev"
}

resource "cloudflare_r2_bucket" "docs" {
  account_id = var.account_id
  name       = "noveo-docs"
  location   = "WEUR"
}

resource "cloudflare_r2_custom_domain" "docs" {
  count       = var.docs_host != "" && var.primary_domain != "" ? 1 : 0
  account_id  = var.account_id
  bucket_name = cloudflare_r2_bucket.docs.name
  domain      = var.docs_host
  zone_id     = cloudflare_zone.site[var.primary_domain].id
  enabled     = true
  min_tls     = "1.2"
}

# The tab (noveo.dev, and the local dev servers) reads the files across origins.
resource "cloudflare_r2_bucket_cors" "docs" {
  account_id  = var.account_id
  bucket_name = cloudflare_r2_bucket.docs.name
  rules = [{
    allowed = {
      methods = ["GET", "HEAD"]
      origins = ["https://noveo.dev", "https://noveo.localhost", "http://localhost:5173", "http://127.0.0.1:5173"]
    }
    max_age_seconds = 86400
  }]
}
