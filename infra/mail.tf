# Mail that arrives for the primary domain: hello@, webmaster@, postmaster@ and the other role
# addresses. Sending is separate: the Worker's sign-in mail goes out through Cloudflare Email
# Sending (the `EMAIL` binding), whose records sit on cf-bounce.<domain> and don't change here.
#
# Two ways to receive, both off by default so another installation gets no mail records:
#
#   email_routing          Cloudflare Email Routing forwards each address. Its rules and
#                          destinations stay in the dashboard; this file only adopts Routing
#                          itself, so turning it off is a Terraform change.
#   google_workspace_mail  A Google Workspace account receives the domain: Google's MX, an SPF
#                          that allows Google and Cloudflare, and Workspace's DKIM key. The
#                          addresses are Workspace groups or users, managed in that account.
#
# Moving from Routing to Workspace, in order, so no mail bounces:
#   1. Add the domain to the Workspace account, which gives a google-site-verification token.
#      Put it in google_workspace_verification and apply, then verify it in Workspace.
#   2. Create the addresses in Workspace.
#   3. Set email_routing = false and google_workspace_mail = true, and apply TWICE. Turning
#      Routing off removes its locked MX, DKIM and apex SPF, and that can race the new records,
#      so the first apply may fail and the second creates what's missing. Then check that
#      exactly one SPF record is left at the apex (two would void both).
#   4. Generate DKIM in the Admin console (Apps › Gmail › Authenticate email), put the public
#      key in google_workspace_dkim, apply, then press Start authentication there.

variable "email_routing" {
  description = "Cloudflare Email Routing receives the primary domain's mail (enabled in the dashboard first; this adopts it)."
  type        = bool
  default     = false
}

variable "google_workspace_mail" {
  description = "Google Workspace receives the primary domain's mail: Google's MX and an SPF that allows it."
  type        = bool
  default     = false

  validation {
    condition     = !(var.google_workspace_mail && var.email_routing)
    error_message = "Pick one of email_routing and google_workspace_mail: two sets of MX records would split the domain's mail."
  }
}

variable "google_workspace_verification" {
  description = "The google-site-verification token Workspace gives when the primary domain is added to the account (after google-site-verification=). Empty: no record."
  type        = string
  default     = ""
}

variable "google_workspace_dkim" {
  description = "Workspace's DKIM public key for the google._domainkey selector (the whole v=DKIM1; k=rsa; p=… value). Empty: no record."
  type        = string
  default     = ""
}

locals {
  mail_zone = var.primary_domain == "" ? null : cloudflare_zone.site[var.primary_domain].id
  # Whether the primary domain receives mail at all; its DMARC policy is managed only then.
  receives_mail = var.primary_domain != "" && (var.email_routing || var.google_workspace_mail)
  # A TXT value as Cloudflare stores it: quoted strings of at most 255 characters each.
  dkim_content = join(" ", [for s in regexall(".{1,255}", var.google_workspace_dkim) : "\"${s}\""])
}

# Routing was turned on in the dashboard before this file existed, so the first apply adopts it.
# Destroying this resource turns Routing off and removes the records Cloudflare wrote for it.
resource "cloudflare_email_routing_dns" "primary" {
  count   = var.primary_domain != "" && var.email_routing ? 1 : 0
  zone_id = local.mail_zone
  name    = var.primary_domain
}

import {
  for_each = var.primary_domain != "" && var.email_routing ? toset(["adopt"]) : toset([])
  to       = cloudflare_email_routing_dns.primary[0]
  id       = local.mail_zone
}

# The same token as Search Console's (google.tf) is one record, and google.tf keeps it.
resource "cloudflare_dns_record" "workspace_verify" {
  count   = var.primary_domain != "" && var.google_workspace_verification != "" && var.google_workspace_verification != var.google_site_verification ? 1 : 0
  zone_id = local.mail_zone
  name    = var.primary_domain
  type    = "TXT"
  content = "\"google-site-verification=${var.google_workspace_verification}\""
  ttl     = 1
  comment = "Google Workspace domain verification"
}

# Google Workspace's single MX host (support.google.com/a/answer/174125).
resource "cloudflare_dns_record" "workspace_mx" {
  count    = var.primary_domain != "" && var.google_workspace_mail ? 1 : 0
  zone_id  = local.mail_zone
  name     = var.primary_domain
  type     = "MX"
  content  = "smtp.google.com"
  priority = 1
  ttl      = 1
}

# Workspace sends the domain's mail, and Cloudflare Email Sending sends the Worker's. Email
# Sending's envelope is on cf-bounce.<domain>, which has its own SPF, but its include stays here
# too so a message it sends from the apex still passes.
resource "cloudflare_dns_record" "spf" {
  count   = var.primary_domain != "" && var.google_workspace_mail ? 1 : 0
  zone_id = local.mail_zone
  name    = var.primary_domain
  type    = "TXT"
  content = "\"v=spf1 include:_spf.google.com include:_spf.mx.cloudflare.net ~all\""
  ttl     = 1
}

resource "cloudflare_dns_record" "workspace_dkim" {
  count   = var.primary_domain != "" && var.google_workspace_mail && var.google_workspace_dkim != "" ? 1 : 0
  zone_id = local.mail_zone
  name    = "google._domainkey.${var.primary_domain}"
  type    = "TXT"
  content = local.dkim_content
  ttl     = 1
}

# DMARC: anything that fails SPF and DKIM alignment is rejected. Adopted if the zone already has
# a record, as noveo.dev did from the dashboard.
data "cloudflare_dns_records" "dmarc" {
  count   = local.receives_mail ? 1 : 0
  zone_id = local.mail_zone
  type    = "TXT"
  name    = { exact = "_dmarc.${var.primary_domain}" }
}

resource "cloudflare_dns_record" "dmarc" {
  count   = local.receives_mail ? 1 : 0
  zone_id = local.mail_zone
  name    = "_dmarc.${var.primary_domain}"
  type    = "TXT"
  content = "\"v=DMARC1; p=reject;\""
  ttl     = 1
}

import {
  for_each = local.receives_mail ? { for r in data.cloudflare_dns_records.dmarc[0].result : r.id => r if startswith(trim(r.content, "\""), "v=DMARC1") } : {}
  to       = cloudflare_dns_record.dmarc[0]
  id       = "${local.mail_zone}/${each.key}"
}
