// Noveo accounts (Better Auth), for what Pro sells: Noveo hosting and credits. Free never needs
// one. The options live apart from the Worker so scripts/auth-schema.mjs can build the same
// schema from them against a throwaway SQLite.
//
// Sign-ins: ChatGPT (./chatgpt.ts: our Worker trades the code, so a code made for our callback
// is the only one that signs anyone in), GitHub and Google (popups through Better Auth's own
// OAuth), a 6-digit email code, and passkeys. Accounts with the same verified email link.
import type { BetterAuthOptions } from "better-auth";
import { emailOTP } from "better-auth/plugins/email-otp";
import { passkey } from "@better-auth/passkey";
import { chatgpt } from "./chatgpt";
import { sendCode, type EmailEnv } from "./email";
import { billingPlugin, type BillingEnv } from "../billing/stripe";

export type AuthEnv = EmailEnv & BillingEnv & {
  BETTER_AUTH_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
};

/** Where the auth API is mounted (worker/index.ts routes it before vinext). */
export const AUTH_PATH = "/api/auth";

/**
 * The options for one origin (noveo.dev, or localhost in dev). `database` is D1 in the Worker,
 * a node:sqlite database in the schema script.
 */
export function authOptions(env: AuthEnv, origin: string, database: BetterAuthOptions["database"], hooks: { beforeDeleteUser?: (userId: string) => Promise<void> } = {}): BetterAuthOptions {
  const host = new URL(origin).hostname;
  const billing = billingPlugin(env, database);
  const social: NonNullable<BetterAuthOptions["socialProviders"]> = {};
  if (env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET) social.github = { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET };
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) social.google = { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET, prompt: "select_account" };
  return {
    appName: "Noveo",
    baseURL: origin,
    basePath: AUTH_PATH,
    secret: env.BETTER_AUTH_SECRET,
    database,
    trustedOrigins: [origin],
    socialProviders: social,
    account: { accountLinking: { enabled: true } },
    // Deleting the account takes its Noveo sites down first (worker/sites/api.ts).
    user: { deleteUser: { enabled: true, beforeDelete: async (user) => { await hooks.beforeDeleteUser?.(user.id); } } },
    session: {
      // A signed cookie answers most session reads without touching D1.
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    // Workers keep no memory between requests: counts go to D1 (the rateLimit table).
    rateLimit: { enabled: true, storage: "database", customRules: { "/email-otp/send-verification-otp": { window: 60, max: 3 } } },
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
    telemetry: { enabled: false },
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: 10 * 60,
        allowedAttempts: 5,
        sendVerificationOTP: ({ email, otp }) => sendCode(env, email, otp),
      }),
      passkey({ rpID: host, rpName: "Noveo", origin }),
      chatgpt({ redirectUri: `${origin}/oauth/callback` }),
      // Pro and credit top-ups (worker/billing/stripe.ts), once Stripe's keys are set.
      ...(billing ? [billing] : []),
    ],
  };
}
