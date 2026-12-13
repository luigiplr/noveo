# TURN for shared sessions (src/collab): browsers that can't reach each other directly relay
# through Cloudflare Realtime TURN, still end-to-end encrypted. The Worker's POST /turn
# (worker/turn.ts) turns the key into short-lived credentials.
#
# Cloudflare returns a TURN key's API token only in the create response, and the provider's
# cloudflare_calls_turn_app kept none, so the key is created by turn-key.sh, which puts the id and
# the token on the Worker as its secrets TURN_KEY_ID and TURN_KEY_API_TOKEN in the same step.
# Bump `turn_key_rotation` to make a new key (the old one is deleted).
variable "turn_key_rotation" {
  description = "Change to replace the TURN key (and the Worker's TURN secrets)."
  type        = number
  default     = 1
}

resource "terraform_data" "turn_key" {
  triggers_replace = [var.turn_key_rotation, var.worker_name]
  provisioner "local-exec" {
    command = "${path.module}/turn-key.sh ${var.account_id} ${var.worker_name} noveo-collab"
  }
}
