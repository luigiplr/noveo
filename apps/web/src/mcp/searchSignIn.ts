// Signing in to a web search service (Settings → Agent → Web search) instead of pasting a key.
// Exa and Tavily both host an MCP server with the MCP authorization spec's OAuth: the tab
// registers itself as a public client with each (RFC 7591) and signs in with PKCE in a popup,
// the same sign-in as the visitor's own MCP servers (userServers.ts mcpSignIn). No borrowed client.
//
// The token and the registered client stay in this browser's IndexedDB (tokenStore, kv), never
// in localStorage, the guest disk or the log. webSearch.ts sends the token to that MCP server.
//
// Checked 2026-12-14: auth.exa.ai's register and token endpoints and mcp.exa.ai/mcp allow browser
// requests (CORS *). mcp.tavily.com's register and token endpoints do too, but mcp.tavily.com/mcp
// doesn't, so Tavily's signed-in search goes through the extension or Relay (netFetch).
import type * as OAuthLib from "oauth4webapi";
import { kv } from "@/ui/kv";
import { tokenStore, type Tokens } from "@/ui/oauth/core";
import { mcpRefresh, mcpSignIn } from "./userServers";

export type SearchService = "exa" | "tavily";

/** Each service's MCP server: the token is bound to this address (RFC 8707). */
const SEARCH_MCP: Record<SearchService, { label: string; url: string }> = {
  exa: { label: "Exa", url: "https://mcp.exa.ai/mcp" },
  tavily: { label: "Tavily", url: "https://mcp.tavily.com/mcp" },
};

/** The registered client, kept for refreshing and for the next sign-in. */
type Client = { as: OAuthLib.AuthorizationServer; clientId: string };
const clientKey = (s: SearchService) => `search.oauth.${s}`;

const stores = new Map<SearchService, ReturnType<typeof tokenStore>>();
function tokensOf(s: SearchService) {
  let store = stores.get(s);
  if (!store) {
    store = tokenStore(`search.${s}`, async (t: Tokens) => {
      const c = await kv.get<Client>(clientKey(s));
      if (!c) throw new Error("not signed in");
      return mcpRefresh(c.as, c.clientId, SEARCH_MCP[s].url, t);
    });
    stores.set(s, store);
  }
  return store;
}

export const searchSignedIn = async (s: SearchService) => !!(await tokensOf(s).load());
export const onSearchSignIn = (s: SearchService, l: () => void) => tokensOf(s).onChange(l);

/** A usable access token, or null when not signed in (or the sign-in has lapsed). */
export async function searchToken(s: SearchService): Promise<string | null> {
  if (!(await tokensOf(s).load())) return null;
  return tokensOf(s).token(SEARCH_MCP[s].label);
}

/** Call from a click: the sign-in window opens first. */
export async function searchSignIn(s: SearchService, signal?: AbortSignal): Promise<void> {
  const prev = await kv.get<Client>(clientKey(s)).catch(() => undefined);
  const { as, clientId, tokens } = await mcpSignIn(SEARCH_MCP[s].url, prev ? { issuer: prev.as.issuer, clientId: prev.clientId } : undefined, signal);
  await kv.set(clientKey(s), { as, clientId } satisfies Client);
  await tokensOf(s).save(tokens);
}

export const searchSignOut = (s: SearchService) => tokensOf(s).clear();
