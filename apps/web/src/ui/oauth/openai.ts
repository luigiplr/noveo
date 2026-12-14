// Sign in with ChatGPT for the agent. Experimental, after Pi's openai-codex provider: Codex CLI's
// public client, whose sign-in ends on localhost:1455. A paired Relay answers there and hands the
// address back; without one the visitor pastes it, as with Anthropic's. Settings shows the
// warning before every sign-in. Model calls go to Codex (src/ui/chatgpt.ts) through the
// extension or Relay. (OpenAI's dynamic client, used before, now takes only a loopback
// redirect_uri, checked 2026-12-14, so it can't come back to noveo.dev.)
// simple-icons dropped OpenAI's mark after 10.4.0; providerMarks.ts keeps a vendored copy.
import { MARKS } from "@/components/factory/providerMarks";
import { finishSignIn, refreshCredentials, startSignIn } from "libfx/chatgpt";
import { relayFirstFetch } from "@/net";
import { relayCallback, relayCallbacks } from "@/relay";
import { account, codexModels, loadCredentials, onAccountChange, saveCredentials, signOut as codexSignOut } from "../chatgpt";
import { messageOf } from "./core";
import type { OAuthProvider, OAuthStatus } from "./types";

const codexNet = { fetch: relayFirstFetch };

function codexStatus(c: Awaited<ReturnType<typeof loadCredentials>>): OAuthStatus {
  if (!c) return { signedIn: false };
  const who = account(c);
  return { signedIn: true, account: who?.email ?? "ChatGPT", detail: who?.plan ? `ChatGPT ${who.plan}` : "Unofficial sign-in" };
}
let status: OAuthStatus = { signedIn: false };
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
  async start({ signal, onPaste } = {}) {
    try {
      if (!onPaste) throw new Error("This sign-in needs the address prompt.");
      const signIn = await startSignIn();
      // A paired Relay answers on localhost:1455 and hands the address back by itself; pasting
      // stays open alongside, for when there's no Relay or it misses the page.
      const relayWait = new AbortController();
      signal?.addEventListener("abort", () => relayWait.abort(), { once: true });
      const fromRelay = (await relayCallbacks()).includes(1455)
        ? relayCallback(relayWait.signal).then((url) => url ?? new Promise<string>(() => {}), () => new Promise<string>(() => {}))
        : new Promise<string>(() => {});
      const address = await Promise.race([
        fromRelay,
        onPaste({
          url: signIn.url,
          message: "Sign in at OpenAI. It then opens a page that doesn't load: copy that page's address and paste it here.",
          placeholder: "http://localhost:1455/auth/callback?code=…",
        }),
      ]).finally(() => relayWait.abort());
      await saveCredentials(await finishSignIn(signIn, address, { ...codexNet, signal }));
      return (status = codexStatus(await loadCredentials()));
    } catch (e) {
      if ((e as Error)?.name === "AbortError") throw e;
      throw new Error(messageOf(e), { cause: e });
    }
  },
  signOut: codexSignOut,
  baseUrl: "https://chatgpt.com/backend-api/codex",
  defaultModel: "gpt-6.1-sol",
  token: codexToken,
  headers: () => ({}),
  models: () => codexModels(),
};
