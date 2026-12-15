// Sign in with ChatGPT: POST /api/auth/sign-in/chatgpt { code, clientId, codeVerifier }.
//
// The tab runs OpenAI's dynamic-client authorize step in a popup (src/ui/oauth/openai.ts) and
// hands us the code. We trade it here, with our own callback as redirect_uri, so the only codes
// that sign anyone in are ones OpenAI sent to noveo.dev. An id_token alone would not do: anyone
// can register a dynamic client under any name and collect id_tokens for it.
//
// The id_token comes straight from OpenAI's token endpoint over TLS, so its claims are read
// as they are (OIDC Core 3.1.3.7). The access and refresh tokens are returned to the tab, which
// keeps them in this browser if it uses ChatGPT for the agent; they are never stored or logged here.
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint, getSessionFromCtx } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { handleOAuthUserInfo } from "better-auth/oauth2";
import * as z from "zod";

const TOKEN = "https://auth.openai.com/api/accounts/oauth/token";
const API = "https://api.openai.com/v1";

type Claims = { sub?: string; email?: string; email_verified?: boolean | string; name?: string; picture?: string };

function claimsOf(idToken: unknown): Claims | null {
  if (typeof idToken !== "string") return null;
  try {
    const part = (idToken.split(".")[1] ?? "").replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part), (c) => c.charCodeAt(0))));
  } catch {
    return null;
  }
}

export const chatgpt = (opts: { redirectUri: string }) =>
  ({
    id: "chatgpt",
    endpoints: {
      signInChatgpt: createAuthEndpoint("/sign-in/chatgpt", {
        method: "POST",
        body: z.object({ code: z.string().min(1).max(4096), clientId: z.string().min(1).max(512), codeVerifier: z.string().min(43).max(128) }),
      }, async (ctx) => {
        const { code, clientId, codeVerifier } = ctx.body;
        const r = await fetch(TOKEN, {
          method: "POST",
          headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ grant_type: "authorization_code", client_id: clientId, code, code_verifier: codeVerifier, redirect_uri: opts.redirectUri, resource: API }),
        });
        const tokens = (await r.json().catch(() => null)) as Record<string, unknown> | null;
        if (!r.ok || !tokens) throw new APIError("BAD_REQUEST", { message: "OpenAI didn't accept the sign-in. Try again." });
        const c = claimsOf(tokens.id_token);
        if (!c?.sub || typeof c.email !== "string" || !c.email) throw new APIError("BAD_REQUEST", { message: "OpenAI sent no email for this account." });

        // Signed in already: this adds ChatGPT to that account (Settings › Noveo › Connect). An
        // anonymous session isn't one: this signs in for real, and the anonymous plugin drops it.
        const session = await getSessionFromCtx(ctx).catch(() => null);
        const current = (session?.user as { isAnonymous?: boolean } | undefined)?.isAnonymous ? null : session;
        const result = await handleOAuthUserInfo(ctx, {
          userInfo: {
            id: c.sub,
            email: c.email.toLowerCase(),
            emailVerified: c.email_verified === true || c.email_verified === "true",
            name: typeof c.name === "string" ? c.name : "",
            image: typeof c.picture === "string" ? c.picture : undefined,
          },
          account: { providerId: "openai", accountId: c.sub, scope: "openid,profile,email" },
          ...(current ? { selectedUser: { userId: current.user.id, profile: "preserve" as const } } : {}),
          source: { method: "oauth", oauth: { providerId: "openai", profile: { sub: c.sub, email: c.email } } },
        });
        if (result.error || !result.data) throw new APIError("UNAUTHORIZED", { message: result.error || "Couldn't sign in." });
        await setSessionCookie(ctx, result.data);
        return ctx.json({
          user: { id: result.data.user.id, email: result.data.user.email, name: result.data.user.name },
          // For the tab only: kept in this browser if it uses ChatGPT for the agent.
          tokens: { access_token: tokens.access_token, refresh_token: tokens.refresh_token, expires_in: tokens.expires_in, scope: tokens.scope, id_token: tokens.id_token },
        });
      }),
    },
  }) satisfies BetterAuthPlugin;
