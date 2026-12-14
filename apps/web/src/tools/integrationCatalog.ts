// add_integration's catalog (integrations.ts) and its install command. No imports, so
// scripts/agent-tools.test.mjs can check the pins and run the command against a stand-in bun.
type Integration = {
  label: string;
  /** Exact versions, at least two weeks old when added (AGENTS.md). */
  packages: string[];
  keys: { name: string; question: string; optional?: boolean }[];
  notes: string;
};

export const CATALOG: Record<string, Integration> = {
  stripe: {
    label: "Stripe",
    packages: ["stripe@23.2.0"],
    keys: [{ name: "STRIPE_SECRET_KEY", question: "Your Stripe secret key? It's under Developers, API keys at dashboard.stripe.com (sk_test_ while you try it)." }],
    notes: `- Server only: lib/stripe.ts exports \`new Stripe(process.env.STRIPE_SECRET_KEY!)\` (import "server-only").
- Checkout: a server action or route handler calls stripe.checkout.sessions.create({ mode, line_items, success_url, cancel_url }) and redirects to session.url.
- Webhooks need a public URL, which the in-tab dev server doesn't have: add app/api/stripe/webhook/route.ts (raw body via await req.text(), stripe.webhooks.constructEvent with STRIPE_WEBHOOK_SECRET) and test it once published.`,
  },
  resend: {
    label: "Resend",
    packages: ["resend@6.41.0"],
    keys: [{ name: "RESEND_API_KEY", question: "Your Resend API key? Create one at resend.com/api-keys." }],
    notes: `- Server only: \`const resend = new Resend(process.env.RESEND_API_KEY)\`, then resend.emails.send({ from, to, subject, html | react }) in a server action or route handler.
- Until the user verifies a domain at resend.com/domains, send from "onboarding@resend.dev", and only to the account's own address.`,
  },
  supabase: {
    label: "Supabase",
    packages: ["@supabase/supabase-js@2.120.0", "@supabase/ssr@0.12.7"],
    keys: [
      { name: "NEXT_PUBLIC_SUPABASE_URL", question: "Your Supabase project URL? It's in Project Settings, API at supabase.com/dashboard." },
      { name: "NEXT_PUBLIC_SUPABASE_ANON_KEY", question: "And its anon (publishable) key, from the same page?" },
    ],
    notes: `- lib/supabase/client.ts: createBrowserClient(url, anonKey) from @supabase/ssr; lib/supabase/server.ts: createServerClient with Next's cookies() (getAll/setAll).
- These two values are public by design; protect data with Row Level Security policies in Supabase, never with a service-role key in the app.
- This project already has its own Postgres (db_query, migrate): use Supabase for what the user asked of it (auth, storage, their existing data).`,
  },
  ai: {
    label: "AI SDK",
    packages: ["ai@7.0.185"],
    keys: [{ name: "AI_GATEWAY_API_KEY", question: "Your Vercel AI Gateway key? Create one in your Vercel dashboard under AI Gateway, API keys." }],
    notes: `- Server only: streamText / generateText from "ai" with a model string like "anthropic/claude-sonnet-5.5" or "openai/gpt-5.6"; AI_GATEWAY_API_KEY routes it through AI Gateway, no provider package needed.
- Chat: app/api/chat/route.ts returns streamText({ model, messages: convertToModelMessages(messages) }).toUIMessageStreamResponse(); the page uses useChat from @ai-sdk/react (bun add it, pinned).
- search_docs "ai sdk" for the current API before writing it.`,
  },
  upstash: {
    label: "Upstash Redis",
    packages: ["@upstash/redis@1.41.1", "@upstash/ratelimit@2.2.4"],
    keys: [
      { name: "UPSTASH_REDIS_REST_URL", question: "Your Upstash Redis REST URL? It's on the database's page at console.upstash.com." },
      { name: "UPSTASH_REDIS_REST_TOKEN", question: "And its REST token, from the same page?" },
    ],
    notes: `- Server only: \`const redis = Redis.fromEnv()\` (reads both variables).
- Rate limiting: new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(10, "10 s") }), then await ratelimit.limit(ip) in a route handler or middleware.`,
  },
};

/** `bun add` with its last lines shown and its own exit code kept (a pipe into tail would hide a failure). */
export const installCommand = (packages: string[]) =>
  `out=$(bun add ${packages.join(" ")} 2>&1); s=$?; printf '%s\\n' "$out" | tail -n 5; exit $s`;
