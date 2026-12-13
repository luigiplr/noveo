# Infrastructure

Terraform owns the Cloudflare side of v0id: the zones, the R2 bucket for the Linux disk
images, and the Worker's custom domains. wrangler deploys the Worker's code (`pnpm deploy`).

```sh
cp terraform.tfvars.example terraform.tfvars   # your account id and domains (not committed)
export CLOUDFLARE_API_TOKEN=...                  # a token for that account (e.g. from a password manager)
terraform init
terraform apply
terraform output nameservers                     # set these at your registrar for domains registered elsewhere
```

The Worker must exist before its custom domains: deploy once with `pnpm deploy`, then apply.
State is local (`terraform.tfstate`, not committed); move it to a remote backend for a team.
