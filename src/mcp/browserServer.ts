// v0id-browser: an MCP server that lives in the page and drives the preview iframe with
// the agent's visible cursor (src/pilot.ts). Tool names and argument shapes follow
// cua-driver's agent tools (get_window_state, click, type_text, set_value, press_key,
// scroll, move_cursor), cut down to one web page: no pid/window_id, and an element is an
// element_index from the latest get_window_state (or cua-driver's element_token form).
// navigate and check_preview are Noveo's own; web_fetch and web_search (webTools.ts) read the
// public web with the tab's own fetch. A client reaches it over the
// SDK's in-memory transport pair (connectBrowserMcp).
import { Server } from "@modelcontextprotocol/sdk/server";
import { Client } from "@modelcontextprotocol/sdk/client";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
  type CallToolResult,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { click, moveCursor, pressKey, say, scroll, setValue, typeText, windowState } from "@/pilot";
import { callWebTool, WEB_TOOLS } from "./webTools";

/** What the page provides that the pilot can't: opening a route, and the build/runtime report. */
export type BrowserHost = {
  navigate(path: string): Promise<string>;
  checkPreview(path?: string): Promise<string>;
  /** The dev server's log, the user's shells in the Linux tab, or the boot log, as text. */
  readLogs(source: LogSource, lines: number, filter?: string): Promise<string>;
};

export type LogSource = "dev-server" | "terminal" | "boot";

export const SERVER_NAME = "v0id-browser";
export const GUIDE_URI = "v0id://browser/guide";

const GUIDE = `v0id-browser drives the app in the side panel like a person, with your cursor visible to the user.
- get_window_state: a screenshot of the panel's viewport plus its interactive elements, each row "[element_index] role "label" value=… (x, y, w x h)".
- click, type_text, set_value, press_key take element_index from the latest get_window_state; every new read replaces the indices, and a stale one is refused (stale_element_token). x,y (screenshot pixels) work for things the list misses.
- type_text inserts text into the field (focus it with element_index); press_key sends Return, Escape, Tab, arrows, with modifiers.
- Action results say the route, the focused element and the page text; read again with get_window_state to see the new layout.
- navigate opens a route in the panel; check_preview reports server/build/runtime errors and the rendered text.
- read_logs reads next dev's full log, the shells the user has open in the Linux tab (what they ran and what it printed), or the Linux boot log.
- search_docs looks things up in bundled Next.js, React, shadcn/ui and Tailwind v4 docs; web_fetch reads a public URL that allows browser requests (a page as markdown, JSON, or an image to look at); web_search finds pages when you have no URL.`;

// Argument shapes copied from cua-driver's tools (cua-driver describe <tool>, 0.73.7), minus the desktop parts.
const elementIndex = { type: "integer", minimum: 0, description: "Element index [N] from the latest get_window_state. Stale once the page is read again." };
const elementToken = { type: "string", pattern: "^s[0-9a-f]{8}:[0-9]+$", description: "Element handle `<snapshot_id>:<row>` from get_window_state: row [11] of snapshot s0000002a is \"s0000002a:11\". Same as element_index, but pinned to its snapshot." };
const px = (axis: "X" | "Y") => ({ type: "number", description: `Screenshot-pixel ${axis} (get_window_state PNG = the panel's viewport in CSS pixels).` });

const TOOLS: Tool[] = [
  {
    name: "get_window_state",
    description:
      "Snapshot the preview panel: a screenshot of its viewport plus its interactive elements (and h1-h3 headings), one row each: `[element_index] role \"label\" value=\"…\" (x, y, w x h)` with states (focused, disabled, checked, href=…). Pass the element_index to click, type_text, set_value, press_key, scroll. Indices stay valid until the next get_window_state; a newer read stales them. Also returns the page text. Use query to narrow (case-insensitive substring, `a|b` for either).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        query: { type: "string", description: "Case-insensitive substring filter; `a|b` matches rows containing either. Indices are not renumbered." },
        include_screenshot: { type: "boolean", description: "Default true. False returns the element list only (saves image tokens)." },
        max_elements: { type: "integer", minimum: 1, description: "Cap on rows listed. Default 150." },
      },
    },
    annotations: { title: "Look at the preview", readOnlyHint: true },
  },
  {
    name: "click",
    description:
      "Click an element of the preview: element_index (preferred) from get_window_state, or x, y in screenshot pixels for things the list misses. The cursor glides there and presses. A click on a link follows it, a submit button submits its form, a checkbox toggles. `modifier` takes cmd/shift/option/ctrl; count 2 double-clicks.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        element_index: elementIndex,
        element_token: elementToken,
        x: px("X"),
        y: px("Y"),
        button: { type: "string", enum: ["left", "right", "middle"], description: "Mouse button. Default left." },
        count: { type: "integer", minimum: 1, maximum: 3, description: "Click count. Default 1." },
        modifier: { type: "array", items: { type: "string" }, description: "Modifier keys: cmd, shift, option/alt, ctrl." },
      },
    },
    annotations: { title: "Click", readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "type_text",
    description:
      "Insert text into the element given by element_index (it is focused first), or the focused element, at its caret, one character at a time (key events and input events, so React state updates). Does not press keys: use press_key for Return, Escape, Tab, arrows. To replace a field's whole value use set_value.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        text: { type: "string", description: "Text to insert." },
        element_index: elementIndex,
        element_token: elementToken,
        x: { ...px("X"), description: "Screenshot-pixel X of the field: with y and no element_index, focuses the field there, then types." },
        y: px("Y"),
        delay_ms: { type: "integer", minimum: 0, maximum: 200, description: "Ms between characters. Default 18 (4 for long text)." },
      },
      required: ["text"],
    },
    annotations: { title: "Type text", readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "set_value",
    description:
      "Set an element's value by element_index: a <select> picks the option whose label or value matches (case-insensitive); a checkbox or radio takes \"true\"/\"false\"; a text field, range or contenteditable gets the whole value replaced. Fires input and change.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        element_index: elementIndex,
        element_token: elementToken,
        value: { type: "string", description: "The new value: an option label or value, true/false, or text." },
      },
      required: ["value"],
    },
    annotations: { title: "Set a value", readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "press_key",
    description:
      "Press and release one key on the focused element, or on element_index after focusing it. Keys: return/enter, escape, tab, space, backspace, delete, up/down/left/right, home, end, pageup, pagedown, or a single character. Return in a form field submits the form; Tab moves focus; space and Return activate buttons.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        key: { type: "string", description: "Key name." },
        modifiers: { type: "array", items: { type: "string" }, description: "cmd, shift, option/alt, ctrl." },
        element_index: elementIndex,
        element_token: elementToken,
        x: { ...px("X"), description: "Screenshot-pixel X: focus what is there, then send the key. With y, no element_index." },
        y: px("Y"),
      },
      required: ["key"],
    },
    annotations: { title: "Press a key", readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "scroll",
    description:
      "Scroll the preview: the scroll container under element_index or x, y, else the page. Element frames move afterwards: read again with get_window_state before acting by x, y.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        direction: { type: "string", enum: ["up", "down", "left", "right"], description: "Scroll direction." },
        amount: { type: "integer", minimum: 1, maximum: 50, description: "Wheel notches (100 px) or pages. Default 3." },
        by: { type: "string", enum: ["line", "page"], description: "Scroll granularity. Default: line." },
        element_index: elementIndex,
        element_token: elementToken,
        x: px("X"),
        y: px("Y"),
      },
      required: ["direction"],
    },
    annotations: { title: "Scroll", readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "move_cursor",
    description: "Move the agent cursor to (x, y) in screenshot pixels and hover there (pointer and mouse over/move events), e.g. to check a hover state.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: { x: { type: "number", description: "Destination X, screenshot pixels." }, y: { type: "number", description: "Destination Y, in the same space as x." } },
      required: ["x", "y"],
    },
    annotations: { title: "Move the cursor", readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "navigate",
    description: "Open a route of the app in the preview panel, e.g. \"/\" or \"/about\" (like a user typing it in the address bar). Returns the page text; call get_window_state to see it.",
    inputSchema: { type: "object", additionalProperties: false, properties: { path: { type: "string", description: "Route path, starting with /." } }, required: ["path"] },
    annotations: { title: "Open a route", readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "check_preview",
    description:
      "Rebuild the preview panel and report: the HTTP status, server and build errors with code frames, the dev overlay, browser runtime errors, and the text the page rendered. `path` (e.g. \"/\" or \"/about\") opens that route; without it, the route the panel is on. Call it after every change.",
    inputSchema: { type: "object", additionalProperties: false, properties: { path: { type: "string", description: "Route to check. Default: the current one." } } },
    annotations: { title: "Check the preview", readOnlyHint: true },
  },
  {
    name: "read_logs",
    description:
      "Read a log as plain text. source \"dev-server\": next dev's output (/tmp/next.log: compiles, requests, server errors, warnings). source \"terminal\": every shell the user has open in the Linux tab, scrollback included, so you can see what they ran and what it printed. source \"boot\": how Linux and next dev started. Returns the last `lines` lines (default 80); `filter` keeps only lines containing it (case-insensitive).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        source: { type: "string", enum: ["dev-server", "terminal", "boot"], description: "Which log. Default dev-server." },
        lines: { type: "integer", minimum: 1, maximum: 500, description: "How many of the last lines. Default 80." },
        filter: { type: "string", description: "Keep only lines containing this (case-insensitive)." },
      },
    },
    annotations: { title: "Read the logs", readOnlyHint: true },
  },
];

const text = (t: string): CallToolResult => ({ content: [{ type: "text", text: t }] });

export function createBrowserServer(host: BrowserHost): Server {
  const server = new Server(
    { name: SERVER_NAME, title: "Noveo preview browser", version: "1.0.0" },
    { capabilities: { tools: {}, resources: {} }, instructions: GUIDE },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [...TOOLS, ...WEB_TOOLS] }));
  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [{ uri: GUIDE_URI, name: "guide", title: "How to use v0id-browser", mimeType: "text/plain" }],
  }));
  server.setRequestHandler(ReadResourceRequestSchema, async ({ params }) => {
    if (params.uri !== GUIDE_URI) throw new Error(`Unknown resource ${params.uri}`);
    return { contents: [{ uri: GUIDE_URI, mimeType: "text/plain", text: GUIDE }] };
  });
  server.setRequestHandler(CallToolRequestSchema, async ({ params }): Promise<CallToolResult> => {
    const a = (params.arguments ?? {}) as any;
    try {
      switch (params.name) {
        case "get_window_state": {
          const s = await windowState(a);
          return {
            content: [{ type: "text", text: s.text }, ...(s.image ? [{ type: "image" as const, data: s.image.data, mimeType: s.image.mimeType }] : [])],
          };
        }
        case "click": return text(await click(a));
        case "type_text": return text(await typeText(a));
        case "set_value": return text(await setValue(a));
        case "press_key": return text(await pressKey(a));
        case "scroll": return text(await scroll(a));
        case "move_cursor": return text(await moveCursor(a));
        case "navigate":
          say(`open ${a.path ?? "/"}`);
          return text(await host.navigate(String(a.path ?? "/")));
        case "check_preview": return text(await host.checkPreview(a.path));
        case "read_logs": {
          const source: LogSource = a.source === "terminal" || a.source === "boot" ? a.source : "dev-server";
          const lines = Math.min(500, Math.max(1, Math.floor(Number(a.lines) || 80)));
          return text(await host.readLogs(source, lines, typeof a.filter === "string" && a.filter ? a.filter : undefined));
        }
        case "web_fetch":
        case "web_search":
        case "search_docs":
          return await callWebTool(params.name, a);
        default:
          return { isError: true, content: [{ type: "text", text: `unknown_tool: ${params.name}` }] };
      }
    } catch (err) {
      // A tool's failure is a result the model reads, not a protocol error.
      return { isError: true, content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }] };
    }
  });
  return server;
}

export type BrowserMcp = { client: Client; server: Server; close(): Promise<void> };

/** A fresh v0id-browser server and a connected client, linked in memory. */
export async function connectBrowserMcp(host: BrowserHost, clientName = "v0id"): Promise<BrowserMcp> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = createBrowserServer(host);
  const client = new Client({ name: clientName, version: "1.0.0" });
  await server.connect(serverSide);
  await client.connect(clientSide);
  return {
    client,
    server,
    async close() {
      await client.close();
      await server.close();
    },
  };
}
