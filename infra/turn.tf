# TURN for shared sessions (src/collab): browsers that can't reach each other directly relay
# through Cloudflare Realtime TURN, still end-to-end encrypted. The Worker's POST /turn
# (worker/turn.ts) turns this key into short-lived credentials; the key's id and API token are
# its secrets TURN_KEY_ID and TURN_KEY_API_TOKEN, set by turn-secrets.sh whenever the key changes.
resource "cloudflare_calls_turn_app" "collab" {
  account_id = var.account_id
  name       = "noveo-collab"
}

resource "terraform_data" "turn_secrets" {
  triggers_replace = [cloudflare_calls_turn_app.collab.uid]
  provisioner "local-exec" {
    command = "${path.module}/turn-secrets.sh ${var.worker_name}"
    environment = {
      TURN_KEY_ID        = cloudflare_calls_turn_app.collab.uid
      TURN_KEY_API_TOKEN = cloudflare_calls_turn_app.collab.key
    }
  }
}
