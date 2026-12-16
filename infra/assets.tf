# The asset host: Noveo's large files in a public R2 bucket on its own domain (assets.noveo.dev),
# behind the edge cache, so serving them runs no Worker. Workers Static Assets refuses any file
# over 25 MiB and copies the disk into every deploy; this holds what doesn't fit there:
#   unk/<version>/…            the Linux disk's pieces (scripts/split-disk.mjs)
#   harness/<id>-<version>/…   the packed CLI harnesses (scripts/pack-harness.mjs)
#   assets/<name>-<hash>.<ext> Wasm over 25 MiB (DuckDB's, ffmpeg's, Biome's, Typst's; vite-large-asset.ts)
#   site/<path>                a deploy's new /_next/static and /assets files, which the version
#                              before it serves while the new one reaches every edge (worker/siteFiles.ts)
# Every key is immutable. pnpm deploy uploads what's missing before the Worker
# (scripts/upload-assets.mjs, with the deploy's own credentials); the app's side is
# src/assetHost.ts, whose ASSET_ORIGIN must match `assets_host`. Nothing is ever deleted
# here by the deploy: old bakes are a few hundred MB each, which costs cents a month.
#
# The app is cross-origin isolated (COEP require-corp, apps/web/worker/headers.ts), so every
# answer carries CORS and CORP cross-origin. They're set by a response header rule, not only the
# bucket's CORS policy: the edge cache ignores Vary, so a copy cached from a request without an
# Origin would otherwise go out without Access-Control-Allow-Origin to everyone after it. The
# files are public and fetched without credentials, so the origin is `*`.
# Applied with a token that has R2 edit and the zone's Cache Rules and Transform Rules edit (see README).

variable "assets_host" {
  description = "Where the large files are served (an R2 custom domain under the primary zone). Empty: none."
  type        = string
  default     = "assets.noveo.dev"
}

resource "cloudflare_r2_bucket" "assets" {
  account_id = var.account_id
  name       = "noveo-assets"
  location   = "WEUR"
}

resource "cloudflare_r2_custom_domain" "assets" {
  count       = var.assets_host != "" && var.primary_domain != "" ? 1 : 0
  account_id  = var.account_id
  bucket_name = cloudflare_r2_bucket.assets.name
  domain      = var.assets_host
  zone_id     = cloudflare_zone.site[var.primary_domain].id
  enabled     = true
  min_tls     = "1.2"
}

# Preflights (none are expected: the app sends plain GETs) and requests that reach the bucket.
resource "cloudflare_r2_bucket_cors" "assets" {
  account_id  = var.account_id
  bucket_name = cloudflare_r2_bucket.assets.name
  rules = [{
    allowed = {
      methods = ["GET", "HEAD"]
      origins = ["*"]
    }
    expose_headers  = ["Content-Length", "ETag"]
    max_age_seconds = 86400
  }]
}

# Cache everything on the host at the edge: the pieces have no file extension, which Cloudflare
# wouldn't cache by default. A year, whatever the object says, since every key is immutable. A
# miss or an error is never cached: the deploy checks a key before uploading it, and a cached 404
# would hide the file from everyone once it's there.
resource "cloudflare_ruleset" "assets_cache" {
  count       = var.assets_host != "" && var.primary_domain != "" ? 1 : 0
  zone_id     = cloudflare_zone.site[var.primary_domain].id
  name        = "Cache settings"
  description = "Cache rules for ${var.primary_domain}."
  kind        = "zone"
  phase       = "http_request_cache_settings"
  rules = [{
    ref         = "assets_cache"
    description = "Cache ${var.assets_host} for a year at the edge, never a miss"
    expression  = "(http.host eq \"${var.assets_host}\")"
    action      = "set_cache_settings"
    action_parameters = {
      cache = true
      edge_ttl = {
        mode    = "override_origin"
        default = 31536000
        status_code_ttl = [{
          status_code_range = { from = 400, to = 599 }
          value             = -1
        }]
      }
      browser_ttl = { mode = "respect_origin" }
    }
  }]
}

# CORS and CORP on every answer, cached or not (see the top of this file), and noindex.
resource "cloudflare_ruleset" "assets_headers" {
  count       = var.assets_host != "" && var.primary_domain != "" ? 1 : 0
  zone_id     = cloudflare_zone.site[var.primary_domain].id
  name        = "Response headers"
  description = "Response header rules for ${var.primary_domain}."
  kind        = "zone"
  phase       = "http_response_headers_transform"
  rules = [{
    ref         = "assets_cors"
    description = "CORS and CORP cross-origin on ${var.assets_host}, for the cross-origin isolated app"
    expression  = "(http.host eq \"${var.assets_host}\")"
    action      = "rewrite"
    action_parameters = {
      headers = {
        "Access-Control-Allow-Origin"   = { operation = "set", value = "*" }
        "Access-Control-Expose-Headers" = { operation = "set", value = "Content-Length, ETag" }
        "Cross-Origin-Resource-Policy"  = { operation = "set", value = "cross-origin" }
        "X-Content-Type-Options"        = { operation = "set", value = "nosniff" }
        # The disk's pieces, the CLI packs and the Wasm: files, never pages for search engines.
        "X-Robots-Tag" = { operation = "set", value = "noindex, nofollow" }
      }
    }
  }]
}
