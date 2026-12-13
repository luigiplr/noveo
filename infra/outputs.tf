output "nameservers" {
  description = "Point each domain's registrar at these."
  value       = { for d, z in cloudflare_zone.site : d => z.name_servers }
}

output "disk_bucket" {
  value = cloudflare_r2_bucket.disks.name
}
