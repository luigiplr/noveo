// pi passes each built-in provider's own base URL (api.anthropic.com, api.openai.com) to its SDK,
// so ANTHROPIC_BASE_URL and OPENAI_BASE_URL don't reach it: through a gateway it would call the
// provider directly with the gateway's key. Its models.json (~/.pi/agent) can move a built-in
// provider: before each start the gateway's URLs are merged in, or the ones put there last time
// taken out, leaving the person's own entries alone. URLs only; the key stays in the environment.
import * as linux from "@/linux";
import { PI_GATEWAY } from "./guestScripts";
import { anthropicBase, type Gateway } from "./gateways";


/** Points pi's Anthropic and OpenAI providers at the gateway, or back at their own APIs (null). */
export async function routePi(g: Gateway | null) {
  const want = g ? { anthropic: anthropicBase(g), openai: g.base } : {};
  await linux.guestExec("sh", ["-lc", PI_GATEWAY, "sh", JSON.stringify(want)], { timeoutMs: 20_000 }).catch(() => {});
}
