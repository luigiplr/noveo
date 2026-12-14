// The docs servers that fit a kind of project (src/targets.ts), connected by default: the first
// time a project of that kind gets an agent, each one that needs no account is added to
// Settings → Connections, where it can be switched off or removed like any other. A removed one
// stays removed (the added list is remembered). One that needs a sign-in (Expo) is only
// suggested there, since signing in takes the person's click.
import { kv } from "@/ui/kv";
import { targetOf } from "@/targets";
import { addServer, loadServers } from "./userServers";

const KEY = "mcp.kindDefaults";

let running: Promise<void> = Promise.resolve();

/** Adds the kind's no-account docs servers that were never added before. */
export function connectKindDefaults(kind: string | undefined): Promise<void> {
  // One at a time, so two quick turns don't add a server twice.
  running = running.then(async () => {
    const wanted = targetOf(kind).connections.filter((c) => c.auth === "none");
    if (!wanted.length) return;
    const done = new Set((await kv.get<string[]>(KEY).catch(() => undefined)) ?? []);
    const have = new Set((await loadServers()).map((s) => s.url.replace(/\/+$/, "")));
    const fresh = wanted.filter((c) => !done.has(c.url));
    if (!fresh.length) return;
    for (const c of fresh) {
      if (!have.has(c.url)) await addServer({ name: c.name, url: c.url, auth: "none", enabled: true });
      done.add(c.url);
    }
    await kv.set(KEY, [...done]);
  }).catch((e) => console.warn("[mcp] default connections:", e));
  return running;
}
