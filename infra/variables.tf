variable "account_id" {
  description = "The Cloudflare account that hosts Noveo."
  type        = string
}

variable "primary_domain" {
  description = "The domain the app is served on, e.g. noveo.dev (Unicode for an IDN). Empty: workers.dev only."
  type        = string
  default     = ""
}

variable "bing_webmaster" {
  description = "Add the primary site to Bing Webmaster Tools, verify it by DNS and submit its sitemap. Needs BING_WEBMASTER_API_KEY in the environment."
  type        = bool
  default     = false
}

variable "google_site_verification" {
  description = "The token Google Search Console shows for a Domain property (after google-site-verification=). Empty: no record."
  type        = string
  default     = ""
}

variable "redirect_domains" {
  description = "Domains that redirect to the primary domain. e.g. vøid.dev, v0id.build. Write IDNs in Unicode, as Cloudflare stores them."
  type        = list(string)
  default     = []
}

variable "worker_name" {
  description = "The Worker's name; must match wrangler.jsonc."
  type        = string
  default     = "noveo"
}

variable "ascii_hostnames" {
  description = "The punycode form of each IDN among the domains (Terraform has no IDNA function), e.g. { \"vøid.dev\" = \"xn--vid-0na.dev\" }."
  type        = map(string)
  default     = {}
}
