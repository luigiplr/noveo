# noveo.dev in Bing Webmaster Tools: added to the account, proved by DNS and given its sitemap.
# Bing has no Terraform provider, so bing-webmaster.mjs speaks its JSON API with
# BING_WEBMASTER_API_KEY from the environment. It adopts an existing site and never removes a
# site or sitemap from Bing. Opt in with bing_webmaster = true; other installations need no key.

locals {
  bing_enabled  = var.bing_webmaster && var.primary_domain != ""
  bing_site_url = "https://${var.primary_domain}/"
}

resource "terraform_data" "bing_site" {
  count = local.bing_enabled ? 1 : 0
  triggers_replace = {
    site   = local.bing_site_url
    script = filesha256("${path.module}/bing-webmaster.mjs")
  }

  provisioner "local-exec" {
    command = "node ${path.module}/bing-webmaster.mjs ensure '${local.bing_site_url}'"
  }
}

data "external" "bing_site" {
  count      = local.bing_enabled ? 1 : 0
  program    = ["node", "${path.module}/bing-webmaster.mjs", "read", local.bing_site_url]
  depends_on = [terraform_data.bing_site]
}

# Bing's own per-site label pointed at verify.bing.com. It must be DNS-only, not proxied.
resource "cloudflare_dns_record" "bing_verify" {
  count   = local.bing_enabled ? 1 : 0
  zone_id = cloudflare_zone.site[var.primary_domain].id
  name    = "${data.external.bing_site[0].result.dns_code}.${var.primary_domain}"
  type    = "CNAME"
  content = "verify.bing.com"
  ttl     = 1
  proxied = false
}

resource "terraform_data" "bing_verify" {
  count = local.bing_enabled ? 1 : 0
  triggers_replace = {
    record = cloudflare_dns_record.bing_verify[0].id
  }

  provisioner "local-exec" {
    command = "node ${path.module}/bing-webmaster.mjs verify '${local.bing_site_url}'"
  }
}

resource "terraform_data" "bing_sitemap" {
  count = local.bing_enabled ? 1 : 0
  triggers_replace = {
    site    = local.bing_site_url
    sitemap = "${local.bing_site_url}sitemap.xml"
    script  = filesha256("${path.module}/bing-webmaster.mjs")
  }

  provisioner "local-exec" {
    command = "node ${path.module}/bing-webmaster.mjs sitemap '${local.bing_site_url}' '${local.bing_site_url}sitemap.xml'"
  }

  depends_on = [terraform_data.bing_verify]
}
