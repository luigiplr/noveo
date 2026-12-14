// A model source's address as people paste it, repaired to the base URL an OpenAI-compatible
// client wants: a scheme (https, or http for this machine), no endpoint on the end (a pasted
// .../v1/chat/completions), no trailing slash, and /v1 for a bare server address (where
// OpenAI-compatible servers serve their API: Aperture, vLLM, Ollama, LM Studio, LiteLLM).
// An address it can't read is left as typed, for the settings to flag.
// No imports: scripts/base-url.test.mjs runs this file in Node.

const LOCAL = /^(localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0|\[::1\])(?::\d+)?$/i;
/** Endpoints people paste by mistake, as path endings to cut off. */
const ENDPOINT = /\/(?:chat\/completions|completions|responses|messages|models|embeddings)\/?$/i;

export function repairBaseUrl(input: string): string {
  const typed = input.trim().replace(/^["'<]+|["'>]+$/g, "").trim();
  if (!typed) return input;
  // A scheme-less address: http only for this machine (an https page may call that), else https.
  const withScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : `${LOCAL.test(typed.split("/")[0]!) ? "http" : "https"}://${typed}`;
  let u: URL;
  try { u = new URL(withScheme); } catch { return input; }
  if (!/^https?:$/.test(u.protocol) || !u.hostname) return input;
  let path = u.pathname.replace(ENDPOINT, "").replace(/\/+$/, "");
  if (!path) path = "/v1";
  return `${u.origin}${path}${u.search}`;
}
