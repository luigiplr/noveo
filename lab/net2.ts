import { tunnelFetch } from "../src/net";
const r: Record<string, string> = {};
(window as any).net = r;
for (const u of ["https://openrouter.ai/api/v1/models", "https://ai-gateway.vercel.sh/v1/models", "https://api.openai.com/v1/models", "https://api.anthropic.com/v1/models", "https://sse.dev/test", "https://api.groq.com/openai/v1/models", "https://example.com/"]) {
  const t = performance.now();
  try { const res = await tunnelFetch(u); r[u] = `${res.status} in ${Math.round(performance.now() - t)} ms`; await res.arrayBuffer(); }
  catch (e) { r[u] = "ERR " + String((e as Error).message ?? e).slice(0, 120); }
}
r.done = "ok";
