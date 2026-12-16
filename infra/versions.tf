terraform {
  required_version = ">= 1.9"
  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "5.29.0"
    }
    external = {
      source  = "hashicorp/external"
      version = "2.3.5"
    }
    posthog = {
      source  = "PostHog/posthog"
      version = "1.0.28"
    }
  }
}

# The token comes from the environment (CLOUDFLARE_API_TOKEN); see infra/README.md.
provider "cloudflare" {}
