// The ChatGPT sign-in's flow (./openai.ts): Codex CLI's paste-the-address sign-in, with a paired
// Relay catching localhost:1455. Loaded on first use.
import { finishSignIn, startSignIn } from "libfx/chatgpt";
import { relayCallback, relayCallbacks } from "@/relay";
import { loadCredentials, saveCredentials } from "../chatgpt";
import { messageOf } from "./core";
import { codexNet, codexStatus, setStatus } from "./openai";
import type { OAuthProvider } from "./types";

export const start: OAuthProvider["start"] = async ({ signal, onPaste } = {}) => {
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
    return setStatus(codexStatus(await loadCredentials()));
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    throw new Error(messageOf(e), { cause: e });
  }
};
