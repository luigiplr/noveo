# Infrastructure

Terraform owns the Cloudflare side of Noveo: the zones, the Worker's custom domains and the
redirect from the other domains to the primary one (`redirects.tf`). wrangler deploys the
Worker's code and its static assets, the Linux disk's pieces included (`pnpm deploy`).

```sh
cp terraform.tfvars.example terraform.tfvars   # your account id and domains (not committed)
export CLOUDFLARE_API_TOKEN=...                  # a token for that account (e.g. from a password manager)
terraform init
terraform apply
terraform output nameservers                     # set these at your registrar for domains registered elsewhere
```

The Worker must exist before its custom domains: deploy once with `pnpm deploy`, then apply.

`turn.tf` makes the Cloudflare Realtime TURN key that shared sessions fall back to, and puts its
id and token on the Worker as secrets (`turn-secrets.sh`, through wrangler, so the token in the
environment needs Workers Scripts edit as well as Calls edit).
State is local (`terraform.tfstate`, not committed); move it to a remote backend for a team.
