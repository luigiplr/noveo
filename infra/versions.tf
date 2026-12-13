terraform {
  required_version = ">= 1.9"
  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "5.29.0"
    }
  }
}

# The token comes from the environment (CLOUDFLARE_API_TOKEN); see infra/README.md.
provider "cloudflare" {}
