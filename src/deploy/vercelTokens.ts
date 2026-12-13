// When a signed-in Vercel credential needs a new access token, and what it becomes after one.
// No imports beyond types, so node --test can load it (scripts/vercel-tokens.test.mjs).
import type { Credentials } from "./store";

type VercelCredential = Credentials["vercel"];

/** Renew this long before expiry: a deploy polls its build for minutes with the one token. */
export const RENEW_BEFORE_MS = 10 * 60_000;

/** A pasted token never expires here; a sign-in's token does, and has a refresh token to renew it. */
export const needsRenewal = (c: VercelCredential, now = Date.now()) =>
  !!c.refreshToken && typeof c.expiresAt === "number" && c.expiresAt - RENEW_BEFORE_MS <= now;

/** The credential with a new token; the team choice and the rest stay. A refresh grant may leave out a rotated refresh token. */
export const withTokens = (c: VercelCredential, t: { accessToken: string; refreshToken?: string; expiresAt?: number }): VercelCredential => ({
  ...c,
  token: t.accessToken,
  refreshToken: t.refreshToken ?? c.refreshToken,
  expiresAt: t.expiresAt,
});
