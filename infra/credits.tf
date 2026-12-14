# Noveo credits (Pro): models without your own key, through Cloudflare AI Gateway, with zero
# data retention. The noveo.dev Worker (worker/credits/proxy.ts) meters each request against
# the account's balance and calls the gateway's OpenAI-compatible endpoint with
# AI_GATEWAY_TOKEN (an API token with AI Gateway Run, a Worker secret).
#
# Zero retention, end to end:
#   - zdr = true routes requests to the providers' zero-data-retention endpoints. It applies only
#     to Unified Billing (Cloudflare-managed provider credentials, paid from the account's AI
#     Gateway credits), never to our own provider keys, so byok_only stays false and no provider
#     key is stored in the gateway. Check each model supports ZDR in Cloudflare's model catalog.
#   - collect_logs = false: no request or response logs. Unified Billing still records each
#     request's metadata (model, tokens, cost) for billing, never its prompt or reply.
#   - No Logpush, log classification, OpenTelemetry export, DLP or guardrails (each inspects or
#     exports traffic), and no cache (a cached reply is a stored reply).
#   - The Worker sends no custom metadata and asks per request for no log and no cache.
resource "cloudflare_ai_gateway" "credits" {
  account_id                 = var.account_id
  id                         = "noveo"
  authentication             = true
  zdr                        = true
  byok_only                  = false
  collect_logs               = false
  logpush                    = false
  log_classification         = false
  cache_ttl                  = 0
  cache_invalidate_on_update = false
  rate_limiting_interval     = 0
  rate_limiting_limit        = 0
}
