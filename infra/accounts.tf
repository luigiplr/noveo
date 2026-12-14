# Noveo accounts (worker/auth, Better Auth): users, sessions, linked sign-ins, passkeys and
# rate-limit counts, in D1. Agreeing to the terms starts an anonymous account; Pro needs a real one.
# Its schema is migrations/ (scripts/auth-schema.mjs), applied with
#   wrangler d1 migrations apply noveo-accounts --remote
# and its id goes in wrangler.jsonc's d1_databases (binding DB).
resource "cloudflare_d1_database" "accounts" {
  account_id = var.account_id
  name       = "noveo-accounts"
}

output "accounts_database_id" {
  description = "wrangler.jsonc d1_databases[0].database_id (binding DB)."
  value       = cloudflare_d1_database.accounts.id
}

# Anonymous accounts nobody uses any more are deleted hourly by the noveo Worker's scheduled
# handler (worker/auth/cleanup.ts); its cron is in wrangler.jsonc, deployed with the Worker.
