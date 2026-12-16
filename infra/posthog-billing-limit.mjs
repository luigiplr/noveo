// Keep the personal organization's spending caps at $0. The paid plan allows
// multiple projects, but usage stops at each free allowance instead of producing
// a bill. PostHog's UI owns these writes: its billing endpoint refuses personal
// API keys. This check fails loudly if a limit drifts; never prints the key.
const key = process.env.POSTHOG_API_KEY;
if (!key) throw new Error("POSTHOG_API_KEY is not set (1Password Personal: PostHog Terraform (personal projects))");

const EXPECTED = {
  product_analytics: 0,
  posthog_ai: 0,
  inbox_usage: 0,
  replay_vision: 0,
  posthog_code_usage: 0,
};

const response = await fetch("https://us.posthog.com/api/billing/", { headers: { authorization: `Bearer ${key}` } });
const body = await response.json();
if (!response.ok) throw new Error(`PostHog billing read ${response.status}: ${body.detail || body.code || "failed"}`);
const wrong = Object.entries(EXPECTED).filter(([product, limit]) => body.custom_limits_usd?.[product] !== limit);
if (wrong.length > 0) {
  throw new Error(`PostHog billing limits must be $0 for ${wrong.map(([product]) => product).join(", ")}; set them in Settings → Organization → Billing (the API refuses personal-key writes)`);
}
console.info("PostHog billing limits: $0 for analytics, AI, inbox, replay vision and desktop");
