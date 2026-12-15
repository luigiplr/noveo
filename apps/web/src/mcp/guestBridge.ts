// noveo-mcp: how every harness in Linux reaches the MCP servers that live in the page. It is a host
// command (unkernel's addCommand: a program in the guest that this page answers), and it bridges
// a guest program to one server over stdio, so a CLI talks to it as to any local MCP server:
//
// - noveo: Noveo's own tools, the ones fx's Chat has (./noveoServer.ts).
// - each MCP server the person added in Settings → Connections (./userServers.ts), called from
//   this tab with its token, so neither the token nor the server's address reaches Linux.
// - each plugin extension that is on (src/plugins/guestMcp.ts), in its sandbox, its WebAssembly
//   compiled by the browser rather than run under emulation.
//
// Claude Code, Codex and OpenCode get every server in their MCP config at launch
// (src/harness/mcpServers.ts). Anything with a shell (pi, fx's terminal, scripts) uses the
// one-shot forms; images a tool returns are saved under /tmp/noveo-mcp and named by path.
//
//   noveo-mcp list                             the servers, one a line
//   noveo-mcp tools <server> [tool]            its instructions, tools and their arguments (./toolDoc.ts)
//   noveo-mcp call <server> <tool> [json|-]    one call ("-" reads the arguments from stdin)
//   noveo-mcp <server>                         an MCP server on stdin/stdout (newline-delimited JSON-RPC)
//
// Only programs in this tab's Linux can run a host command. Each server gets what it gets with
// fx: an extension exactly the grant the person gave it, a connection the person's own sign-in.
import type { HostCommand } from "unkernel/web";
import type { Client, JSONRPCMessage, Transport } from "@modelcontextprotocol/client";

const GUEST_MCP = "noveo-mcp";
/** Where unkernel puts host commands; configs name the full path, so PATH doesn't matter. */
export const GUEST_MCP_PATH = `/run/kw/bin/${GUEST_MCP}`;

/** A server noveo-mcp can reach: a name for configs and the command line, and a way to open it. */
export type BridgeServer = {
  name: string;
  label: string;
  /** Other names it answers to (a plugin's npm name). */
  aliases?: string[];
  /** What it does, for `list` (a plugin's description). */
  about?: string;
  open(): Promise<{ transport: Transport; close(): Promise<void> }>;
};

/** A config- and shell-safe server name. */
export const bridgeName = (s: string, fallback = "server") =>
  s.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || fallback;

/** Every server a harness gets: Noveo's own first, then the person's connections, then plugins. Names are unique. */
export async function bridgeServers(): Promise<BridgeServer[]> {
  const [{ NOVEO_SERVER, openNoveoServer }, connections, plugins] = await Promise.all([
    import("./noveoServer"),
    import("./userServers").then(async (m) => (await m.loadServers()).filter((s) => s.enabled).map((s): BridgeServer => ({
      name: bridgeName(s.name),
      label: s.name,
      async open() {
        const transport = await m.serverTransport(s);
        return { transport, close: () => transport.close().catch(() => {}) };
      },
    }))).catch((e) => { console.warn("[noveo-mcp] connections:", e); return []; }),
    import("@/plugins/guestMcp").then((m) => m.pluginServers()).catch((e) => { console.warn("[noveo-mcp] plugins:", e); return []; }),
  ]);
  const taken = new Set<string>();
  const unique = (name: string) => {
    let n = name, i = 2;
    while (taken.has(n)) n = `${name}-${i++}`;
    taken.add(n);
    return n;
  };
  return [
    { name: NOVEO_SERVER, label: "Noveo", open: openNoveoServer },
    ...connections,
    ...plugins,
  ].map((s) => ({ ...s, name: unique(s.name) }));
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

/** Pipes newline-delimited JSON-RPC between the guest program and the server until stdin ends. */
async function serve(s: BridgeServer, ctx: Parameters<HostCommand>[0]) {
  const { transport: t, close } = await s.open();
  const out = ctx.stdout.getWriter();
  // One write at a time, in order.
  let writing: Promise<void> = Promise.resolve();
  t.onmessage = (m) => {
    // An HTTP server wants the agreed protocol version on later requests; a client would set it, so the bridge does.
    const version = (m as { result?: { protocolVersion?: unknown } }).result?.protocolVersion;
    if (typeof version === "string") t.setProtocolVersion?.(version);
    writing = writing.then(() => out.write(encoder.encode(`${JSON.stringify(m)}\n`))).catch(() => {});
  };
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
    await close();
    out.releaseLock();
  }
  return 0;
}

/** A short-lived MCP client to one server, for the one-shot forms. */
async function withClient<T>(s: BridgeServer, fn: (c: Client) => Promise<T>): Promise<T> {
  const { Client } = await import("@modelcontextprotocol/client");
  const { transport, close } = await s.open();
  const client = new Client({ name: GUEST_MCP, version: "1.0.0" });
  try {
    await client.connect(transport);
    return await fn(client);
  } finally {
    await client.close().catch(() => {});
    await close();
  }
}

let shots = 0;
/** An image a tool returned, saved where the calling program can open it. */
async function saveImage(data: string, mimeType: string): Promise<string> {
  const { guestExec } = await import("@/linux");
  const path = `/tmp/noveo-mcp/image-${++shots}.${mimeType === "image/jpeg" ? "jpg" : mimeType === "image/webp" ? "webp" : "png"}`;
  const bytes = Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0));
  const r = await guestExec("sh", ["-c", 'mkdir -p "$(dirname "$1")" && cat > "$1"', "sh", path], { input: bytes });
  return r.exitCode === 0 ? `Image: ${path}` : "An image that couldn't be saved.";
}

const USAGE = `usage: ${GUEST_MCP} list | tools <server> [tool] | call <server> <tool> [json|-] | <server>
Reaches Noveo's MCP servers in the browser (Noveo's own tools, your connections, plugins) from this Linux.
`;

/** The host command. */
const guestMcpCommand: HostCommand = async (ctx) => {
  const err = ctx.stderr.getWriter();
  const out = ctx.stdout.getWriter();
  const say = async (w: WritableStreamDefaultWriter<Uint8Array | string>, t: string) => { await w.write(encoder.encode(t.endsWith("\n") ? t : `${t}\n`)); };
  const done = (code: number) => { err.releaseLock(); out.releaseLock(); return code; };
  const [cmd, ...rest] = ctx.args;
  try {
    if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h") { await say(cmd ? out : err, USAGE); return done(cmd ? 0 : 2); }
    const servers = await bridgeServers();
    const find = async (name: string | undefined) => {
      const s = servers.find((x) => x.name === name || x.aliases?.includes(name ?? ""));
      if (!s) await say(err, `${GUEST_MCP}: no server ${JSON.stringify(name ?? "")}; there are: ${servers.map((x) => x.name).join(", ")}`);
      return s;
    };
    if (cmd === "list") { await say(out, servers.map((s) => `${s.name}\t${s.label}${s.about ? ` — ${s.about.slice(0, 200)}` : ""}`).join("\n")); return done(0); }
    if (cmd === "tools") {
      const s = await find(rest[0]);
      if (!s) return done(1);
      // Everything a call needs in one read: the server's instructions, whole descriptions, readable arguments.
      const [{ serverDoc, toolDoc }, { instructions, tools }] = await Promise.all([
        import("./toolDoc"),
        withClient(s, async (c) => ({ instructions: c.getInstructions(), tools: (await c.listTools()).tools })),
      ]);
      if (rest[1]) {
        const t = tools.find((x) => x.name === rest[1]);
        if (!t) { await say(err, `${GUEST_MCP}: ${s.name} has no tool ${JSON.stringify(rest[1])}; it has: ${tools.map((x) => x.name).join(", ")}`); return done(1); }
        await say(out, `${toolDoc(t)}\n\nJSON Schema: ${JSON.stringify(t.inputSchema)}`);
      } else await say(out, serverDoc(s.name, instructions, tools));
      return done(0);
    }
    if (cmd === "call") {
      const s = await find(rest[0]);
      if (!s) return done(1);
      if (!rest[1]) { await say(err, USAGE); return done(2); }
      const raw = rest[2] === "-" ? await readAll(ctx.stdin) : rest.slice(2).join(" ") || "{}";
      let args: Record<string, unknown>;
      try { args = JSON.parse(raw) as Record<string, unknown>; } catch { await say(err, `${GUEST_MCP}: the arguments aren't JSON`); return done(2); }
      const tool = rest[1];
      // A failed call shows the tool's arguments too, so the next try needs no separate lookup.
      const usage = async (c: Client) => {
        const { toolDoc } = await import("./toolDoc");
        const t = (await c.listTools().catch(() => ({ tools: [] }))).tools.find((x) => x.name === tool);
        return t ? `\n\n${toolDoc(t)}` : `\n\nSee: ${GUEST_MCP} tools ${s.name}`;
      };
      const r = await withClient(s, async (c) => {
        try {
          const res = await c.callTool({ name: tool, arguments: args }, { signal: ctx.signal });
          return res.isError ? { ...res, content: [...((res.content ?? []) as object[]), { type: "text", text: (await usage(c)).trim() }] } : res;
        } catch (e) {
          if (ctx.signal.aborted) throw e;
          return { isError: true, content: [{ type: "text", text: `${(e as Error).message}${await usage(c)}` }] };
        }
      });
      const content = (r.content ?? []) as Array<{ type: string; text?: string; data?: string; mimeType?: string }>;
      const parts: string[] = [];
      for (const c of content) parts.push(c.type === "text" ? c.text ?? "" : c.type === "image" && c.data ? await saveImage(c.data, c.mimeType ?? "image/png") : `[${c.type}${c.mimeType ? ` ${c.mimeType}` : ""}]`);
      await say(r.isError ? err : out, parts.join("\n"));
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
/** Adds the host command once per page (Linux boots once per page), linked onto every shell's PATH. */
export function addGuestMcp(): Promise<void> {
  return (added ??= import("@/linux").then(async (l) => {
    await l.addHostCommand(GUEST_MCP, guestMcpCommand);
    // A login shell's PATH (fx's terminal runs `sh -lc`) leaves out /run/kw/bin, as for `wp` (src/wp/controller.ts).
    await l.exec(`command -v ${GUEST_MCP} >/dev/null 2>&1 || sudo -n ln -sf ${GUEST_MCP_PATH} /usr/local/bin/${GUEST_MCP} 2>/dev/null || true`, 10_000);
  }).catch((e) => { added = null; throw e; }));
}
