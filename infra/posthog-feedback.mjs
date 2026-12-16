// Noveo's support widget, as the Feedback button needs it (apps/web/src/usage.ts): Support on,
// the widget served only to noveo.dev and local development, nothing asked of the sender but the
// message. PostHog's Terraform provider has no setting for it. Idempotent; never prints the key
// or the widget's token, which it keeps.
const key = process.env.POSTHOG_API_KEY;
if (!key) throw new Error("POSTHOG_API_KEY is not set (1Password Personal: PostHog Terraform (personal projects))");
const project = process.argv[2];
if (!/^\d+$/u.test(project ?? "")) throw new Error("usage: node posthog-feedback.mjs <project id>");

const WIDGET = {
  widget_enabled: true,
  widget_domains: ["https://noveo.dev", "http://localhost:5173", "https://noveo.localhost"],
  widget_color: "#8fb0ff",
  widget_greeting_text: "Tell us what broke, what is missing, or what you would like. A person reads every message.",
  widget_placeholder_text: "Your feedback",
  widget_require_email: false,
  widget_collect_name: false,
};

const url = `https://us.posthog.com/api/environments/${project}/`;
const headers = { authorization: `Bearer ${key}`, "content-type": "application/json" };
const read = async (response) => {
  const body = await response.json();
  if (!response.ok) throw new Error(`PostHog project ${project} answered ${response.status}: ${body.detail || body.code || "failed"}`);
  return body;
};

const current = await read(await fetch(url, { headers }));
// PATCH replaces conversations_settings whole, so the widget's own token is carried over.
const settings = { ...current.conversations_settings, ...WIDGET };
const updated = await read(await fetch(url, { method: "PATCH", headers, body: JSON.stringify({ conversations_enabled: true, conversations_settings: settings }) }));
if (!updated.conversations_enabled || !updated.conversations_settings?.widget_public_token) throw new Error("PostHog Support is not on, or the widget has no token");
console.info(`PostHog support widget on for project ${project}: ${WIDGET.widget_domains.join(", ")}`);
