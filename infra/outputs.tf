output "nameservers" {
  description = "Point each domain's registrar at these."
  value       = { for d, z in cloudflare_zone.site : d => z.name_servers }
}
