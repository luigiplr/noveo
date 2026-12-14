// Sign in with ChatGPT for the agent. Experimental, after Pi's openai-codex provider: Codex CLI's
// public client, whose sign-in ends on localhost:1455. A paired Relay answers there and hands the
// address back; without one the visitor pastes it, as with Anthropic's. Settings shows the
// warning before every sign-in. Model calls go to Codex (src/ui/chatgpt.ts) through the
// extension or Relay. (OpenAI's dynamic client, used before, now takes only a loopback
// redirect_uri, checked 2026-12-14, so it can't come back to noveo.dev.) The sign-in
// (./openaiFlow.ts) loads on first use.
// simple-icons dropped OpenAI's mark after 10.4.0; providerMarks.ts keeps a vendored copy.
import { MARKS } from "@/components/factory/providerMarks";
import { refreshCredentials } from "libfx/chatgpt";
import { relayFirstFetch } from "@/net";
import { account, codexModels, loadCredentials, onAccountChange, saveCredentials, signOut as codexSignOut } from "../chatgpt";
import { lazyStart } from "./core";
import type { OAuthProvider, OAuthStatus } from "./types";

export const codexNet = { fetch: relayFirstFetch };

export function codexStatus(c: Awaited<ReturnType<typeof loadCredentials>>): OAuthStatus {
  if (!c) return { signedIn: false };
  const who = account(c);
  return { signedIn: true, account: who?.email ?? "ChatGPT", detail: who?.plan ? `ChatGPT ${who.plan}` : "Unofficial sign-in" };
}
let status: OAuthStatus = { signedIn: false };
/** Keeps what start() (./openaiFlow.ts) signed in as. */
export const setStatus = (s: OAuthStatus) => (status = s);
onAccountChange(() => void loadCredentials().then((c) => { status = codexStatus(c); }));

/** A current Codex access token, refreshed first when it has under a minute left. */
async function codexToken() {
  let c = await loadCredentials();
  if (!c) throw new Error("Sign in with ChatGPT in Settings first.");
  if (c.expiresAt && c.expiresAt - Date.now() < 60_000) {
    c = await refreshCredentials(c, codexNet);
    await saveCredentials(c);
  }
  return c.accessToken;
}

export const openai: OAuthProvider = {
  id: "oauth-openai",
  label: "ChatGPT",
  logo: { path: MARKS.openai, title: "OpenAI" },
  flow: "paste",
  pastes: "address",
  note: "ChatGPT Plus or Pro. Unofficial.",
  warning: {
    title: "This ChatGPT sign-in is unofficial",
    points: [
      "It signs in through Codex CLI's OAuth client and calls Codex the way Codex does. OpenAI didn't give Noveo one.",
      "OpenAI can revoke the token, limit your account or suspend your ChatGPT access, even if signing in works.",
      "You take responsibility and liability for using it, including if you lose access.",
    ],
    acknowledge: "I understand, and I take responsibility and liability for it.",
    confirm: "Continue to OpenAI",
    picture: { provider: "OpenAI", providerMark: MARKS.openai, cli: "Codex CLI" },
  },
  available: () => true,
  status: () => status,
  load: async () => (status = codexStatus(await loadCredentials())),
  onChange: (listener) => onAccountChange(() => void loadCredentials().then((c) => { status = codexStatus(c); listener(); })),
  start: lazyStart(async () => (await import("./openaiFlow")).start),
  signOut: codexSignOut,
  baseUrl: "https://chatgpt.com/backend-api/codex",
  defaultModel: "gpt-6.1-sol",
  token: codexToken,
  headers: () => ({}),
  models: () => codexModels(),
};
