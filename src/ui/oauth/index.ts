// Sign-in providers for Settings' "Sign in" group.
// Each is an OAuthProvider (./types.ts): render `signInProviders()` generically. An entry
// whose build lacks a client id (VITE_…, see README) reports available() false and is
// left out.
import { anthropic } from "./anthropicOAuth";
import { eurouter } from "./eurouter";
import { huggingface } from "./huggingface";
import { openai } from "./openai";
import { openrouter } from "./openrouter";
import { pollinations } from "./pollinations";
import { vercel } from "./vercel";
import type { OAuthProvider } from "./types";

export type { DeviceCode, OAuthLogo, OAuthProvider, OAuthStatus, OAuthWarning, PasteRequest, StartOptions } from "./types";

/** Every provider this build knows, in display order (including unavailable ones). */
export const OAUTH_PROVIDERS: readonly OAuthProvider[] = [vercel, openai, anthropic, openrouter, huggingface, pollinations, eurouter];

export type OAuthId = OAuthProvider["id"];

/** The ones to show. */
export const signInProviders = () => OAUTH_PROVIDERS.filter((p) => p.available());

export const oauthOf = (id: string): OAuthProvider | undefined => OAUTH_PROVIDERS.find((p) => p.id === id);
export const isOAuthId = (id: string): id is OAuthId => id.startsWith("oauth-") && !!oauthOf(id);

/** Reads every stored sign-in once at start, so status() answers synchronously after. */
export const loadSignIns = () => Promise.all(OAUTH_PROVIDERS.map((p) => p.load().catch(() => null)));
