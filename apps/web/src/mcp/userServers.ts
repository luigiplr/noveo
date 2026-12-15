// The visitor's own MCP servers (Settings → Connections): remote servers the agent can use, by
// URL, with an optional bearer token or an OAuth sign-in. They are called from this tab (the
// MCP SDK's Streamable HTTP client over netFetch, so a server that blocks browsers falls back
// to the visitor's own extension or Relay), never through a server of ours. Their tools join
// the agent through libfx's MCP adapter, each name prefixed with the server's. The list and
// every token stay in this browser's IndexedDB.
//
// OAuth follows the MCP authorization spec with oauth4webapi: the server's protected resource
// metadata (RFC 9728) names its authorization server, whose metadata (RFC 8414) is read; the
// tab registers itself as a public client (RFC 7591) and signs in with PKCE in a popup.
import type * as OAuthLib from "oauth4webapi";
import { netFetch } from "@/net";
import { kv } from "@/ui/kv";
import { popupSignIn, publicClient, redirectUri, tokenStore, type Tokens } from "@/ui/oauth/core";
import { attachSkills, detachSkills, forgetSkills } from "./skillHub";

export type UserServer = {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  auth: "none" | "bearer" | "oauth";
  /** A token the visitor pasted (auth "bearer"). */
  bearer?: string;
  /** What signing in found (auth "oauth"): the authorization server, the registered client, the scope. */
  oauth?: { as: OAuthLib.AuthorizationServer; clientId: string; scope: string };
};

const KEY = "mcp.servers";
let servers: UserServer[] | null = null;
const listeners = new Set<() => void>();
export const onServersChange = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

export async function loadServers(): Promise<UserServer[]> {
  return (servers ??= (await kv.get<UserServer[]>(KEY).catch(() => undefined)) ?? []);
}
async function saveServers(next: UserServer[]) {
  servers = next;
  await kv.set(KEY, next);
  for (const l of listeners) l();
}

/** A tool-name prefix from the server's name: letters, digits and _ only. */
const prefixOf = (s: Pick<UserServer, "name" | "id">) => (s.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 24) || s.id) + "__";

export function checkUrl(url: string): string | null {
  try {
    const u = new URL(url.trim());
    if (u.protocol !== "https:" && !(u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname))) return "Use an https:// address.";
    return null;
  } catch {
    return "That isn't a web address.";
  }
}

export async function addServer(s: Omit<UserServer, "id">): Promise<UserServer> {
  const list = await loadServers();
  const server = { ...s, id: `s${Date.now().toString(36)}`, url: s.url.trim(), name: s.name.trim() || new URL(s.url).hostname };
  await saveServers([...list, server]);
  return server;
}

export async function updateServer(id: string, patch: Partial<UserServer>) {
  const list = await loadServers();
  if (patch.enabled === false || patch.url !== undefined) forgetSkills(skillKey(id));
  await saveServers(list.map((s) => (s.id === id ? { ...s, ...patch } : s)));
}

export async function removeServer(id: string) {
  forgetSkills(skillKey(id));
  await saveServers((await loadServers()).filter((s) => s.id !== id));
  await tokensOf(id).clear().catch(() => {});
}

// --- OAuth -----------------------------------------------------------------------------------

const stores = new Map<string, ReturnType<typeof tokenStore>>();
function tokensOf(id: string) {
  let s = stores.get(id);
  if (!s) {
    s = tokenStore(`mcp.${id}`, async (t: Tokens) => {
      const server = (await loadServers()).find((x) => x.id === id);
      if (!server?.oauth) throw new Error("not signed in");
      return mcpRefresh(server.oauth.as, server.oauth.clientId, server.url, t);
    });
    stores.set(id, s);
  }
  return s;
}

export const signedIn = async (id: string) => !!(await tokensOf(id).load());

const lib = () => import("oauth4webapi");

/** The server's authorization server and the scopes it asks for (RFC 9728, then RFC 8414). */
async function discover(url: string): Promise<{ as: OAuthLib.AuthorizationServer; scope: string }> {
  const o = await lib();
  const net = { [o.customFetch]: netFetch } as const;
  let issuer = new URL(new URL(url).origin);
  let scope = "";
  for (const resource of [new URL(url), new URL(new URL(url).origin)]) {
    try {
      const rs = await o.processResourceDiscoveryResponse(resource, await o.resourceDiscoveryRequest(resource, net));
      if (rs.authorization_servers?.[0]) issuer = new URL(rs.authorization_servers[0]);
      scope = (rs.scopes_supported ?? []).join(" ");
      break;
    } catch { /* older servers have no resource metadata: their origin is the issuer */ }
  }
  let as: OAuthLib.AuthorizationServer | null = null;
  for (const algorithm of ["oauth2", "oidc"] as const) {
    try { as = await o.processDiscoveryResponse(issuer, await o.discoveryRequest(issuer, { ...net, algorithm })); break; } catch {}
  }
  if (!as?.authorization_endpoint || !as.token_endpoint) throw new Error("This server doesn't offer a sign-in this browser can use. Try a token instead.");
  return { as, scope };
}

/** Signs in to a server (call from a click: the popup opens first). Saves the tokens. */
export async function signIn(id: string, signal?: AbortSignal): Promise<void> {
  const server = (await loadServers()).find((s) => s.id === id);
  if (!server) throw new Error("That server is gone.");
  const known = server.oauth ? { issuer: server.oauth.as.issuer, clientId: server.oauth.clientId } : undefined;
  const { as, clientId, scope, tokens } = await mcpSignIn(server.url, known, signal);
  await updateServer(id, { auth: "oauth", oauth: { as, clientId, scope } });
  await tokensOf(id).save({ ...tokens, account: new URL(server.url).hostname });
}

/**
 * An MCP server's OAuth sign-in (call from a click: the popup opens first): discovery, a public
 * client registered once (RFC 7591; `known` reuses one from the same issuer), PKCE, and the code
 * grant, with the token bound to `url` (RFC 8707). Saves nothing: the caller keeps what it returns.
 */
export async function mcpSignIn(url: string, known?: { issuer: string; clientId: string }, signal?: AbortSignal) {
  let found: { as: OAuthLib.AuthorizationServer; scope: string; clientId: string } | null = null;
  let verifier = "", sent = "";
  const back = await popupSignIn(async (state) => {
    const o = await lib();
    const { as, scope } = await discover(url);
    let clientId = known?.issuer === as.issuer ? known.clientId : "";
    if (!clientId) {
      if (!as.registration_endpoint) throw new Error("This server needs an app registered by hand. Try a token instead.");
      const r = await o.dynamicClientRegistrationRequest(as, {
        client_name: "Noveo",
        redirect_uris: [redirectUri()],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      }, { [o.customFetch]: netFetch });
      clientId = String((await o.processDynamicClientRegistrationResponse(r)).client_id);
    }
    found = { as, scope, clientId };
    sent = state;
    verifier = o.generateRandomCodeVerifier();
    // RFC 8707: the token is for this server only.
    return publicClient(as, () => clientId).authorizeUrl(state, verifier, scope, { resource: url });
  }, { signal });
  if (!found) throw new Error("Sign-in didn't start.");
  const f = found as { as: OAuthLib.AuthorizationServer; scope: string; clientId: string };
  const o = await lib();
  const client = { client_id: f.clientId };
  const params = o.validateAuthResponse(f.as, client, back, sent);
  // The code grant with `resource` too, as the MCP spec asks (publicClient's exchange has no room for it).
  const r = await o.authorizationCodeGrantRequest(f.as, client, o.None(), params, redirectUri(), verifier, { [o.customFetch]: netFetch, signal, additionalParameters: { resource: url } });
  return { ...f, tokens: tokensFrom(await o.processAuthorizationCodeResponse(f.as, client, r)) };
}

/** The refresh grant for an MCP server's token, bound to `url` like the sign-in. */
export async function mcpRefresh(as: OAuthLib.AuthorizationServer, clientId: string, url: string, t: Tokens): Promise<Tokens> {
  if (!t.refreshToken) throw new Error("not signed in");
  const o = await lib();
  const client = { client_id: clientId };
  const r = await o.refreshTokenGrantRequest(as, client, o.None(), t.refreshToken, { [o.customFetch]: netFetch, additionalParameters: { resource: url } });
  return tokensFrom(await o.processRefreshTokenResponse(as, client, r), t);
}

const tokensFrom = (r: OAuthLib.TokenEndpointResponse, keep?: Tokens): Tokens => ({
  accessToken: r.access_token,
  refreshToken: r.refresh_token ?? keep?.refreshToken,
  ...(typeof r.expires_in === "number" ? { expiresAt: Date.now() + r.expires_in * 1000 } : {}),
  account: keep?.account,
  detail: keep?.detail,
});

export const signOut = (id: string) => tokensOf(id).clear();

// --- connecting ---------------------------------------------------------------------------

/** The server's requests: the tab's fetch, with its token. */
function fetchFor(s: UserServer): typeof fetch {
  return async (input, init) => {
    const headers = new Headers(init?.headers);
    const token = s.auth === "bearer" ? s.bearer?.trim() : s.auth === "oauth" ? await tokensOf(s.id).token(s.name) : "";
    if (token) headers.set("authorization", `Bearer ${token}`);
    return netFetch(input, { ...init, headers });
  };
}

/** A transport to the server from this tab, with its token: for fx's client here, and for noveo-mcp's bridge to the harnesses in Linux (src/mcp/guestBridge.ts). */
export async function serverTransport(s: UserServer) {
  const { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/client");
  return new StreamableHTTPClientTransport(new URL(s.url), { fetch: fetchFor(s) });
}

async function connect(s: UserServer) {
  const { Client } = await import("@modelcontextprotocol/client");
  const client = new Client({ name: "noveo", version: "1.0.0" });
  await client.connect(await serverTransport(s));
  return client;
}

const withTimeout = <T,>(p: Promise<T>, ms: number, what: string) =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`${what} didn't answer within ${ms / 1000} s.`)), ms))]);

/** Settings' check: connects and counts the tools. */
export async function testServer(s: UserServer): Promise<{ tools: string[] }> {
  const client = await withTimeout(connect(s), 15_000, s.name);
  try {
    const r = await client.listTools();
    return { tools: r.tools.map((t) => t.name) };
  } finally {
    void client.close().catch(() => {});
  }
}

/**
 * The enabled servers' tools for an agent, through libfx's MCP adapter. A server that fails to
 * connect is left out (and named in `failed`), so one bad server never stops a turn.
 */
export async function userMcpTools(): Promise<{ tools: import("libfx/mcp").McpAdapter["tools"]; instructions: string; failed: string[]; close(): Promise<void> }> {
  const list = (await loadServers()).filter((s) => s.enabled);
  if (!list.length) return { tools: [], instructions: "", failed: [], close: async () => {} };
  const [{ createMcpAdapter }, { fxClient }] = await Promise.all([import("libfx/mcp"), import("./fxClient")]);
  const failed: string[] = [];
  const adapters = (await Promise.all(list.map(async (s) => {
    try {
      const client = await withTimeout(connect(s), 15_000, s.name);
      const mcp = await createMcpAdapter(fxClient(client), { serverName: s.name, prefix: prefixOf(s) });
      // A server that serves skills lists them in Settings → Skills and the agent's index (./skillHub).
      await attachSkills(skillKey(s.id), s.name, "connection", client, () => connect(s)).catch((e) => console.warn(`[mcp] ${s.name}'s skills:`, (e as Error).message));
      return { s, mcp };
    } catch (e) {
      console.warn(`[mcp] ${s.name} is unavailable:`, (e as Error).message);
      failed.push(s.name);
      return null;
    }
  }))).filter((a) => a !== null);
  return {
    tools: adapters.flatMap((a) => a.mcp.tools),
    instructions: adapters.filter((a) => a.mcp.instructions.trim()).map((a) => `${a.s.name} (tools ${prefixOf(a.s)}*):\n${a.mcp.instructions.trim().slice(0, 2000)}`).join("\n\n"),
    failed,
    close: async () => {
      for (const a of adapters) detachSkills(skillKey(a.s.id));
      await Promise.all(adapters.map((a) => a.mcp.close().catch(() => {})));
    },
  };
}

const skillKey = (id: string) => `connection:${id}`;

/** Changes when the agent's set of servers does (factory.ts makes a new agent then). */
export async function serversSignature(): Promise<string> {
  return JSON.stringify((await loadServers()).filter((s) => s.enabled).map((s) => [s.id, s.url, s.auth, s.bearer?.length ?? 0]));
}
