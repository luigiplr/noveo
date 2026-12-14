// add_integration: a service wired into the app in one step, as v0 and Lovable offer. The tool
// asks the person for the keys it needs (ask_user's secret fields: stored in this browser and
// .env.local, never shown to the model), installs pinned packages with bun, and hands the agent
// short setup notes for the code it then writes. A short catalog on purpose: services that work
// from a Next.js app with an API key and nothing else to sign up for in Noveo.
import { devKind, exec } from "@/linux";
import { secretNames } from "@/secrets";
import type { AskQuestion } from "@/agent";
import type { HostTool } from "./types";

type Integration = {
  label: string;
  /** Exact versions, at least two weeks old when added (AGENTS.md). */
  packages: string[];
  keys: { name: string; question: string; optional?: boolean }[];
  notes: string;
};

const CATALOG: Record<string, Integration> = {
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

export function addIntegrationTool(ask: ((q: AskQuestion[], signal?: AbortSignal) => Promise<string[]>) | undefined): HostTool {
  return {
    name: "add_integration",
    description: `Adds a service to the app in one step: asks the user for its keys (stored as secrets), installs its packages, and returns setup notes for the code to write. One of: ${Object.entries(CATALOG).map(([id, i]) => `${id} (${i.label})`).join(", ")}. For anything else, bun add and ask_user with a secret field.`,
    idempotent: false,
    inputSchema: { type: "object", properties: { name: { type: "string", enum: Object.keys(CATALOG) } }, required: ["name"] },
    async execute(input, { signal }) {
      const id = String((input as { name?: unknown }).name ?? "");
      const it = CATALOG[id];
      if (!it) throw new Error(`no integration "${id}"; one of ${Object.keys(CATALOG).join(", ")}`);
      if (devKind() === "wordpress") throw new Error("this is a WordPress site: use a WordPress plugin for that instead");
      const lines: string[] = [];

      const have = new Set(await secretNames());
      const missing = it.keys.filter((k) => !have.has(k.name));
      if (missing.length) {
        if (!ask) lines.push(`Keys not set yet: ${missing.map((k) => k.name).join(", ")}. Ask the user with ask_user and a secret field for each.`);
        else {
          await ask(missing.map((k) => ({ question: k.question, secret: k.name })), signal);
          const now = new Set(await secretNames());
          const still = missing.filter((k) => !now.has(k.name)).map((k) => k.name);
          lines.push(still.length ? `The user skipped ${still.join(", ")}: the code must handle it missing, or ask again later.` : `Keys set: ${missing.map((k) => k.name).join(", ")}.`);
        }
      } else lines.push(`Keys already set: ${it.keys.map((k) => k.name).join(", ")}.`);

      // The exit code is bun's, not tail's.
      const r = await exec(`out=$(bun add ${it.packages.join(" ")} 2>&1); s=$?; printf '%s\\n' "$out" | tail -n 5; exit $s`, 180_000, signal);
      lines.push(r.code === 0 ? `Installed ${it.packages.join(", ")}.` : `Installing failed (exit ${r.code ?? "timeout"}):\n${r.output.trim()}\nRetry with run: bun add ${it.packages.join(" ")}`);
      lines.push(`Code reads them as process.env.NAME (.env.local, which next dev reloads). Never write a key into a file.\n\n${it.label} setup:\n${it.notes}`);
      return lines.join("\n");
    },
  };
}
