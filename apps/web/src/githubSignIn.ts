// "Sign in with GitHub": GitHub's device code sign-in (RFC 8628). The visitor enters a code at
// github.com/login/device; nothing comes back to a callback page or to localhost.
//
// github.com/login/device/code and /login/oauth/access_token answer no CORS (a preflight gets a
// 404, checked 2026-12-14), so both requests go through the Noveo Network extension or a paired
// Noveo Relay (relayedFetch), never straight from the tab: a form POST is a simple request, so a
// direct try would reach GitHub, spend a code or a poll, and only then fail. The sign-in is
// offered only when one of them is there (canReachBlocked). The API, api.github.com, allows CORS,
// so the token is used from the tab like a pasted one (src/github.ts).
//
// The client: Noveo's own OAuth app (device flow on) from VITE_GITHUB_CLIENT_ID. Without it, the
// client of gh, GitHub's CLI, with the scopes gh asks for (cli/cli internal/authflow/flow.go).
// That isn't Noveo's client, so it is opt-in behind GITHUB_WARNING.
import { siGithub } from "simple-icons";
import { relayedFetch } from "@/net";
import { messageOf, publicClient } from "@/ui/oauth/core";
import type { OAuthWarning } from "@/ui/oauth/types";
import type { SignInTab } from "@/ui/signInTab";

const NOVEO_CLIENT_ID = (import.meta.env.VITE_GITHUB_CLIENT_ID as string | undefined)?.trim() ?? "";
// Import, push and new repositories; `workflow` lets a push carry .github/workflows files.
const NOVEO_SCOPE = "repo workflow";
const GH_CLIENT_ID = "178c6fc778ccc68e1d6a";
const GH_SCOPE = "repo read:org gist";

/** Without Noveo's own GitHub app, the sign-in is gh's (behind GITHUB_WARNING). */
export const githubUsesCli = () => !NOVEO_CLIENT_ID;

/**
 * GitHub's token endpoint answers a pending or failed device grant with 200 and an `error` in
 * the body, where RFC 8628 (and oauth4webapi) expect a 400. This turns those into the 400.
 */
const githubFetch: typeof fetch = async (input, init) => {
  const r = await relayedFetch(input, init);
  if (r.status !== 200) return r;
  const text = await r.text();
  let error = false;
  try { error = typeof (JSON.parse(text) as { error?: unknown } | null)?.error === "string"; } catch {}
  return new Response(text, { status: error ? 400 : 200, headers: { "content-type": "application/json" } });
};

const github = publicClient(
  // GitHub has no discovery document: these are the endpoints its docs and gh use.
  {
    issuer: "https://github.com",
    authorization_endpoint: "https://github.com/login/oauth/authorize",
    token_endpoint: "https://github.com/login/oauth/access_token",
    device_authorization_endpoint: "https://github.com/login/device/code",
  },
  () => NOVEO_CLIENT_ID || GH_CLIENT_ID,
  { fetch: githubFetch },
);

export const GITHUB_WARNING: OAuthWarning = {
  title: "Sign in the way gh does",
  points: [
    "It uses the sign-in of gh, GitHub's command-line tool, and the same API. GitHub hasn't given Noveo a sign-in of its own.",
    "GitHub could revoke the token at any time. A pasted token avoids that.",
    "The token can read and change your repositories and gists, and read your organizations. It stays in this browser.",
  ],
  acknowledge: "By continuing, you take responsibility and liability for using it.",
  confirm: "Continue to GitHub",
  notice: true,
  picture: { provider: "GitHub", providerMark: siGithub.path, cli: "gh", cliMark: siGithub.path },
};

/**
 * The device code sign-in: `tab` (reserved inside the click) goes to GitHub's code page,
 * `onCode` shows the code here too, and this waits until it's entered. Resolves with the token.
 */
export async function githubDeviceToken(tab: SignInTab, signal: AbortSignal, onCode: (code: string) => void): Promise<string> {
  try {
    const { tokens } = await github.device(githubUsesCli() ? GH_SCOPE : NOVEO_SCOPE, { signal, onDeviceCode: (c) => { tab.go(c.verificationUrl); onCode(c.userCode); } });
    return tokens.accessToken;
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    throw new Error(messageOf(e), { cause: e });
  }
}
