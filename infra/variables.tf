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

variable "disk_bucket" {
  description = "R2 bucket for the Linux disk images."
  type        = string
  default     = "v0id-disks"
}
