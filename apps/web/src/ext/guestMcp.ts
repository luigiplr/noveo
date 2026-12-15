// Installed packages' extensions for every harness in Linux, not only Noveo's own agent. A host
// command, noveo-mcp, bridges a guest program to an extension's MCP server in its sandbox
// (./host.ts openSandbox): the CLI talks MCP over stdio as it would to any local server, and the
// server runs in the browser at full speed, its WebAssembly compiled by the browser rather than
// under emulation in Linux. Claude Code, Codex and OpenCode get each server in their MCP config at
// launch (src/harness/extMcp.ts); anything with a shell (pi, scripts) uses the one-shot forms:
//
//   noveo-mcp list                       the servers, one a line
//   noveo-mcp tools <server>             its tools and what they take
//   noveo-mcp call <server> <tool> [json|-]   one call ("-" reads the arguments from stdin)
//   noveo-mcp <server>                   an MCP server on stdin/stdout (newline-delimited JSON-RPC)
//
// Only programs in this tab's Linux can run a host command. The extension gets exactly the grant
// the person gave it, as it does with Noveo's agent.
import type { HostCommand } from "unkernel/web";
import type { JSONRPCMessage } from "@modelcontextprotocol/client";
import { isCompatible } from "./manifest";
import type { InstalledPackage } from "./store";

const GUEST_MCP = "noveo-mcp";
/** Where unkernel puts host commands; configs name the full path, so PATH doesn't matter. */
export const GUEST_MCP_PATH = `/run/kw/bin/${GUEST_MCP}`;

/** A package's server name: its npm name without the scope or a noveo- prefix ("noveo-sculta" → "sculta"). */
function serverName(pkgName: string): string {
  return pkgName.replace(/^@[^/]+\//, "").replace(/^noveo-/, "").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").slice(0, 40) || "ext";
}

type Server = { name: string; pkg: InstalledPackage; entry: string; bundle: Uint8Array };

/** Every extension that is on, by server name (a package's later entries get "-<file>"). */
export async function guestServers(): Promise<Server[]> {
  const { extensionStore } = await import("./store");
  const store = await extensionStore();
  const out: Server[] = [];
  for (const pkg of await store.list()) {
    if (!pkg.enabled || !isCompatible(pkg.manifest)) continue;
    const entries = Object.entries(await store.bundles(pkg.id));
    entries.forEach(([entry, bundle], i) => {
      const file = entry.split("/").at(-1)!.replace(/\.m?js$/, "");
      out.push({ name: i ? `${serverName(pkg.name)}-${serverName(file)}` : serverName(pkg.name), pkg, entry, bundle });
    });
  }
  return out;
}

const encoder = new TextEncoder();

/** Splits a byte stream into lines. */
async function* lines(stream: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder();
  let buf = "";
  for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) {
    buf += decoder.decode(chunk, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      yield buf.slice(0, nl);
      buf = buf.slice(nl + 1);
    }
  }
  buf += decoder.decode();
  if (buf) yield buf;
}

async function readAll(stream: ReadableStream<Uint8Array>) {
  let s = "";
  for await (const l of lines(stream)) s += `${l}\n`;
  return s;
}

/** Starts a server's sandbox, with its kept WebAssembly. */
async function open(s: Server) {
  const [{ openSandbox }, { extensionStore }] = await Promise.all([import("./host"), import("./store")]);
  return openSandbox(s.pkg, s.entry, s.bundle, await (await extensionStore()).assets(s.pkg.id, s.entry));
}

/** Pipes newline-delimited JSON-RPC between the guest program and the extension's server until stdin ends. */
async function serve(s: Server, ctx: Parameters<HostCommand>[0]) {
  const { PostMessageTransport } = await import("@modelcontextprotocol/ext-apps/app-bridge");
  const box = await open(s);
  const out = ctx.stdout.getWriter();
  const t = new PostMessageTransport(box.win, box.win);
  // One write at a time, in order.
  let writing: Promise<void> = Promise.resolve();
  t.onmessage = (m) => { writing = writing.then(() => out.write(encoder.encode(`${JSON.stringify(m)}\n`))).catch(() => {}); };
  await t.start();
  const stop = () => void ctx.stdin.cancel().catch(() => {});
  ctx.signal.addEventListener("abort", stop, { once: true });
  try {
    for await (const line of lines(ctx.stdin)) {
      if (!line.trim()) continue;
      let m: JSONRPCMessage;
      try { m = JSON.parse(line) as JSONRPCMessage; } catch { continue; }
      await t.send(m);
    }
  } finally {
    ctx.signal.removeEventListener("abort", stop);
    await writing;
    await t.close().catch(() => {});
    await box.close();
    out.releaseLock();
  }
  return 0;
}

/** A short-lived MCP client to one server, for the one-shot forms. */
async function withClient<T>(s: Server, fn: (c: import("@modelcontextprotocol/client").Client) => Promise<T>): Promise<T> {
  const [{ Client }, { PostMessageTransport }] = await Promise.all([import("@modelcontextprotocol/client"), import("@modelcontextprotocol/ext-apps/app-bridge")]);
  const box = await open(s);
  const client = new Client({ name: GUEST_MCP, version: "1.0.0" });
  try {
    await client.connect(new PostMessageTransport(box.win, box.win));
    return await fn(client);
  } finally {
    await client.close().catch(() => {});
    await box.close();
  }
}

const USAGE = `usage: ${GUEST_MCP} list | tools <server> | call <server> <tool> [json|-] | <server>
Runs a Noveo package's extension (an MCP server) in the browser for programs in this Linux.
`;

/** The host command. */
const guestMcpCommand: HostCommand = async (ctx) => {
  const err = ctx.stderr.getWriter();
  const out = ctx.stdout.getWriter();
  const say = async (w: WritableStreamDefaultWriter<Uint8Array | string>, t: string) => { await w.write(encoder.encode(t.endsWith("\n") ? t : `${t}\n`)); };
  const done = (code: number) => { err.releaseLock(); out.releaseLock(); return code; };
  const [cmd, ...rest] = ctx.args;
  try {
    const servers = await guestServers();
    const find = async (name: string | undefined) => {
      const s = servers.find((x) => x.name === name || x.pkg.name === name);
      if (!s) await say(err, servers.length ? `${GUEST_MCP}: no server ${JSON.stringify(name ?? "")}; there are: ${servers.map((x) => x.name).join(", ")}` : `${GUEST_MCP}: no extensions are installed and on`);
      return s;
    };
    if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h") { await say(cmd ? out : err, USAGE); return done(cmd ? 0 : 2); }
    if (cmd === "list") { await say(out, servers.map((s) => `${s.name}\t${s.pkg.manifest.noveo.displayName ?? s.pkg.name}`).join("\n") || ""); return done(0); }
    if (cmd === "tools") {
      const s = await find(rest[0]);
      if (!s) return done(1);
      const { tools } = await withClient(s, (c) => c.listTools());
      await say(out, tools.map((t) => `${t.name}: ${(t.description ?? "").split("\n")[0]}\n  ${JSON.stringify(t.inputSchema)}`).join("\n"));
      return done(0);
    }
    if (cmd === "call") {
      const s = await find(rest[0]);
      if (!s) return done(1);
      if (!rest[1]) { await say(err, USAGE); return done(2); }
      const raw = rest[2] === "-" ? await readAll(ctx.stdin) : rest.slice(2).join(" ") || "{}";
      let args: Record<string, unknown>;
      try { args = JSON.parse(raw) as Record<string, unknown>; } catch { await say(err, `${GUEST_MCP}: the arguments aren't JSON`); return done(2); }
      const r = await withClient(s, (c) => c.callTool({ name: rest[1]!, arguments: args }, { signal: ctx.signal }));
      const content = (r.content ?? []) as Array<{ type: string; text?: string; mimeType?: string }>;
      const text = content.map((c) => (c.type === "text" ? c.text ?? "" : `[${c.type}${c.mimeType ? ` ${c.mimeType}` : ""}]`)).join("\n");
      await say(r.isError ? err : out, text);
      return done(r.isError ? 1 : 0);
    }
    const s = await find(cmd);
    if (!s) return done(1);
    err.releaseLock();
    out.releaseLock();
    return await serve(s, ctx);
  } catch (e) {
    try { await say(err, `${GUEST_MCP}: ${(e as Error).message}`); } catch { /* the program went away */ }
    try { return done(1); } catch { return 1; }
  }
};

let added: Promise<void> | null = null;
/** Adds the host command once per Linux. */
export function addGuestMcp(): Promise<void> {
  return (added ??= import("@/linux").then((l) => l.addHostCommand(GUEST_MCP, guestMcpCommand)).catch((e) => { added = null; throw e; }));
}
