# PostHog for the owner's personal products. These projects are deliberately
# separate from Ailio's organization and from each other. The personal API key
# comes from POSTHOG_API_KEY (1Password Personal: "PostHog Terraform (personal
# projects)"); the phc_ project keys in the outputs are public by design.

locals {
  personal_posthog_organization_id = "01a2801a-9d2e-0000-98fb-9f6c70734e18"
  personal_posthog_projects = {
    aiaccounts = { name = "AI Accounts", origin = "https://aiaccounts.app", recording = false }
    # Noveo's app records sessions once a visitor accepts, every word masked and what they make
    # blocked (apps/web/src/usage.ts); its marketing pages stay cookieless counts.
    noveo = { name = "Noveo", origin = "https://noveo.dev", recording = true }
  }
}

provider "posthog" {
  host            = "https://us.posthog.com"
  organization_id = local.personal_posthog_organization_id
}

resource "posthog_project" "personal" {
  for_each = local.personal_posthog_projects
  name     = each.value.name
  timezone = "America/Vancouver"

  lifecycle {
    prevent_destroy = true
  }
}

resource "posthog_project_settings" "personal" {
  for_each = local.personal_posthog_projects

  project_id               = tostring(posthog_project.personal[each.key].id)
  app_urls                 = [each.value.origin]
  recording_domains        = each.value.recording ? [each.value.origin] : []
  session_recording_opt_in = each.value.recording
  # Noveo's app records with consent, so PostHog keeps no IP address for it (/privacy says so).
  anonymize_ips                 = each.value.recording
  heatmaps_opt_in               = false
  surveys_opt_in                = false
  autocapture_web_vitals_opt_in = true
  autocapture_exceptions_opt_in = true
  # Memory-only analytics; the browser clients also use cookieless_mode=always.
  cookieless_server_hash_mode = 1

  # The internal-traffic filter is set in PostHog's UI, by hand.
  lifecycle {
    ignore_changes = [test_account_filters]
  }
}

output "personal_posthog" {
  description = "Personal products' PostHog project ids and public phc_ ingestion keys."
  value = {
    for name, project in posthog_project.personal : name => {
      id     = project.id
      key    = nonsensitive(project.api_token)
      origin = local.personal_posthog_projects[name].origin
    }
  }
}

# The paid plan permits both projects, but no usage bill: stop at the free tier.
resource "terraform_data" "personal_posthog_billing_limit" {
  triggers_replace = {
    script  = filesha256("${path.module}/posthog-billing-limit.mjs")
    project = posthog_project.personal["noveo"].id
  }

  provisioner "local-exec" {
    command = "node ${path.module}/posthog-billing-limit.mjs"
  }
}

# Noveo's Feedback button opens PostHog's support widget (apps/web/src/usage.ts). The provider has
# no setting for it, so a script makes the project match: Support on, the widget served only to
# noveo.dev and local development, no email or name asked for. It keeps the widget's token.
resource "terraform_data" "noveo_feedback_widget" {
  triggers_replace = {
    script  = filesha256("${path.module}/posthog-feedback.mjs")
    project = posthog_project.personal["noveo"].id
  }

  provisioner "local-exec" {
    command = "node ${path.module}/posthog-feedback.mjs ${posthog_project.personal["noveo"].id}"
  }
}
