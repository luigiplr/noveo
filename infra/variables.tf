variable "account_id" {
  description = "The Cloudflare account that hosts v0id."
  type        = string
}

variable "primary_domain" {
  description = "The domain the app is served on, e.g. v0id.build. Empty: workers.dev only."
  type        = string
  default     = ""
}

variable "redirect_domains" {
  description = "Domains that redirect to the primary domain. Write IDNs in Unicode (vøid.dev), as Cloudflare stores them."
  type        = list(string)
  default     = []
}

variable "worker_name" {
  description = "The Worker's name; must match wrangler.jsonc."
  type        = string
  default     = "v0id"
}

variable "ascii_hostnames" {
  description = "The punycode form of each IDN in redirect_domains (Terraform has no IDNA function), e.g. { \"vøid.dev\" = \"xn--vid-0na.dev\" }."
  type        = map(string)
  default     = {}
}
