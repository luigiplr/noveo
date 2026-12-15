// pi passes each built-in provider's own base URL (api.anthropic.com, api.openai.com) to its SDK,
// so ANTHROPIC_BASE_URL and OPENAI_BASE_URL don't reach it: through a gateway it would call the
// provider directly with the gateway's key. Its models.json (~/.pi/agent) can move a built-in
// provider: before each start the gateway's URLs are merged in, or the ones put there last time
// taken out, leaving the person's own entries alone. URLs only; the key stays in the environment.
import * as linux from "@/linux";
import { anthropicBase, type Gateway } from "./gateways";

const MERGE = `const fs = require("node:fs"), dir = process.env.HOME + "/.pi/agent", file = dir + "/models.json", mark = dir + "/.noveo-gateway.json";
const want = JSON.parse(process.argv[1]);
let m = {};
if (fs.existsSync(file)) { try { m = JSON.parse(fs.readFileSync(file, "utf8")); } catch { process.exit(0); } } // theirs and unreadable: leave it
let last = {}; try { last = JSON.parse(fs.readFileSync(mark, "utf8")); } catch {}
const before = JSON.stringify(m);
m.providers = m.providers || {};
for (const id of ["anthropic", "openai"]) {
  const p = m.providers[id] || {};
  if (last[id] && p.baseUrl === last[id]) delete p.baseUrl;
  if (want[id]) p.baseUrl = want[id];
  if (Object.keys(p).length) m.providers[id] = p; else delete m.providers[id];
}
if (!Object.keys(m.providers).length) delete m.providers;
fs.mkdirSync(dir, { recursive: true });
if (JSON.stringify(m) !== before) fs.writeFileSync(file, JSON.stringify(m, null, 2) + "\\n");
fs.writeFileSync(mark, JSON.stringify(want));`;

/** Points pi's Anthropic and OpenAI providers at the gateway, or back at their own APIs (null). */
export async function routePi(g: Gateway | null) {
  const want = g ? { anthropic: anthropicBase(g), openai: g.base } : {};
  await linux.guestExec("sh", ["-lc", 'exec node -e "$0" "$1"', MERGE, JSON.stringify(want)], { timeoutMs: 20_000 }).catch(() => {});
}
