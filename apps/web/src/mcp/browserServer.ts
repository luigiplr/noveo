// v0id-browser: an MCP server that lives in the page and drives the preview iframe with
// the agent's visible cursor (src/pilot.ts). Tool names and argument shapes follow
// cua-driver's agent tools (get_window_state, click, type_text, set_value, press_key,
// scroll, move_cursor), cut down to one web page: no pid/window_id, and an element is an
// element_index from the latest get_window_state (or cua-driver's element_token form).
// navigate and check_preview are Noveo's own, and so are the DevTools ones (console_messages,
// network_requests, evaluate, wait_for: src/pilotDevtools.ts); web_fetch and web_search (webTools.ts) read the
// public web with the tab's own fetch. A client reaches it over the
// SDK's in-memory transport pair (connectBrowserMcp).
import { InMemoryTransport, Server, type CallToolResult, type Tool } from "@modelcontextprotocol/server";
import { Client } from "@modelcontextprotocol/client";
import { say } from "@/pilot";
import { click, moveCursor, pressKey, scroll, setValue, typeText } from "@/pilotInput";
import { consoleMessages, evaluate, networkRequests, setViewport, waitFor } from "@/pilotDevtools";
import { screenshotSite } from "@/siteShot";
import { windowState } from "@/pilotPage";
import { callWebTool, WEB_TOOLS } from "./webTools";

/** What the page provides that the pilot can't: opening a route, and the build/runtime report. */
export type BrowserHost = {
  navigate(path: string): Promise<string>;
  checkPreview(path?: string): Promise<string>;
};

export const SERVER_NAME = "v0id-browser";
export const GUIDE_URI = "v0id://browser/guide";

const GUIDE = `v0id-browser drives the app in the side panel like a person, with your cursor visible to the user.
- get_window_state: a screenshot of the panel's viewport plus its interactive elements, each row "[element_index] role "label" value=… (x, y, w x h)".
- click, type_text, set_value, press_key take element_index from the latest get_window_state; every new read replaces the indices, and a stale one is refused (stale_element_token). x,y (screenshot pixels) work for things the list misses.
- type_text inserts text into the field (focus it with element_index); press_key sends Return, Escape, Tab, arrows, with modifiers.
- Action results say the route, the focused element and the page text; read again with get_window_state to see the new layout.
- navigate opens a route in the panel; check_preview reports server/build/runtime errors and the rendered text.
- set_viewport resizes the panel to a phone or tablet (the user sees it); screenshot_site shows another site's look (colours, fonts, type) to match a design.
- Like DevTools: console_messages reads the page's console, network_requests its requests (status, time, size), evaluate runs JavaScript in the page and returns the result, wait_for waits for text or a selector.
- search_docs looks things up in the docs for this project's framework and libraries; web_fetch reads a public URL that allows browser requests (a page as markdown, JSON, a PDF's text, or an image to look at; a GitHub repo is copied into ~/repos); web_search finds pages when you have no URL; get_web_content reads on in a page either kept.`;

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
    name: "console_messages",
    description: "The page's console (log, info, warn, error, debug, uncaught errors) since it last loaded, oldest first.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        level: { type: "string", enum: ["all", "error", "warn", "info", "log", "debug"], description: "Only this level (warn includes errors). Default all." },
        all: { type: "boolean", description: "Include earlier page loads too. Default false." },
        limit: { type: "integer", minimum: 1, maximum: 300, description: "Newest N. Default 100." },
        clear: { type: "boolean", description: "Empty the log after reading." },
      },
    },
    annotations: { title: "Read the console", readOnlyHint: true },
  },
  {
    name: "network_requests",
    description: "The requests the page made since it loaded (the document, scripts, fetch/XHR, images…): type, status, duration, size and address. No headers or bodies; use evaluate to fetch one again.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        filter: { type: "string", description: "Case-insensitive substring of the address; `a|b` matches either." },
        failed: { type: "boolean", description: "Only failed requests (status 400+ or no response)." },
        limit: { type: "integer", minimum: 1, maximum: 500, description: "Newest N. Default 60." },
      },
    },
    annotations: { title: "List requests", readOnlyHint: true },
  },
  {
    name: "evaluate",
    description: "Run JavaScript in the page, like the DevTools console: an expression (`document.title`), or a function body with `return`. Promises are awaited (15 s limit). Returns the value as JSON, or what it threw. For reading state the screenshot doesn't show: computed styles, localStorage, a fetch's response.",
    inputSchema: { type: "object", additionalProperties: false, properties: { expression: { type: "string", description: "An expression, or statements ending in `return …`." } }, required: ["expression"] },
    annotations: { title: "Run JavaScript", readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "wait_for",
    description: "Wait until text or a CSS selector appears in the page (or, with gone, disappears), e.g. after a click that loads data. Returns how long it took, or that it timed out.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        text: { type: "string", description: "Text to find in the page." },
        selector: { type: "string", description: "CSS selector to find." },
        gone: { type: "boolean", description: "Wait for it to disappear instead." },
        timeout_ms: { type: "integer", minimum: 100, maximum: 60000, description: "Default 10000." },
      },
    },
    annotations: { title: "Wait for the page", readOnlyHint: true },
  },
  {
    name: "set_viewport",
    description: "Resize the preview panel like its device menu: desktop (the panel's width), tablet (820 px) or phone (390 px), optionally sideways. The user sees the change. Then get_window_state shows that layout; set it back to desktop when done, unless the user asked for the size.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        device: { type: "string", enum: ["desktop", "tablet", "phone"] },
        rotated: { type: "boolean", description: "Landscape. Default false; ignored for desktop." },
      },
      required: ["device"],
    },
    annotations: { title: "Resize the preview", readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "screenshot_site",
    description: "Another website's look, to match a design: a screenshot of the page laid out without its scripts, and its colours, fonts, heading sizes, button style and corner radii. Pages that only render with JavaScript come out bare; some images and fonts may be missing.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        url: { type: "string", description: "A public http(s) page." },
        width: { type: "integer", minimum: 320, maximum: 1920, description: "Viewport width. Default 1440." },
        full_page: { type: "boolean", description: "The page from the top down (up to 4000 px) instead of the first screen." },
      },
      required: ["url"],
    },
    annotations: { title: "Look at a site", readOnlyHint: true, openWorldHint: true },
  },
];

const text = (t: string): CallToolResult => ({ content: [{ type: "text", text: t }] });

// The low-level Server on purpose: the tools are plain JSON Schema shared with the agent's own
// tool list, which McpServer would want as zod. The SDK keeps Server for cases like this.
// oxlint-disable-next-line typescript/no-deprecated
function createBrowserServer(host: BrowserHost): Server {
  // oxlint-disable-next-line typescript/no-deprecated
  const server = new Server(
    { name: SERVER_NAME, title: "Noveo preview browser", version: "1.0.0" },
    { capabilities: { tools: {}, resources: {} }, instructions: GUIDE },
  );
  server.setRequestHandler("tools/list", async () => ({ tools: [...TOOLS, ...WEB_TOOLS] }));
  server.setRequestHandler("resources/list", async () => ({
    resources: [{ uri: GUIDE_URI, name: "guide", title: "How to use v0id-browser", mimeType: "text/plain" }],
  }));
  server.setRequestHandler("resources/read", async ({ params }) => {
    if (params.uri !== GUIDE_URI) throw new Error(`Unknown resource ${params.uri}`);
    return { contents: [{ uri: GUIDE_URI, mimeType: "text/plain", text: GUIDE }] };
  });
  server.setRequestHandler("tools/call", async ({ params }): Promise<CallToolResult> => {
    // The model's arguments, as each tool's input schema describes them.
    const a: Record<string, unknown> = params.arguments ?? {};
    try {
      switch (params.name) {
        case "get_window_state": {
          const s = await windowState(a);
          return {
            content: [{ type: "text", text: s.text }, ...(s.image ? [{ type: "image" as const, data: s.image.data, mimeType: s.image.mimeType }] : [])],
          };
        }
        case "click": return text(await click(a));
        case "type_text": return text(await typeText(a as Parameters<typeof typeText>[0]));
        case "set_value": return text(await setValue(a as Parameters<typeof setValue>[0]));
        case "press_key": return text(await pressKey(a as Parameters<typeof pressKey>[0]));
        case "scroll": return text(await scroll(a));
        case "move_cursor": return text(await moveCursor(a as Parameters<typeof moveCursor>[0]));
        case "navigate":
          say(`open ${String(a.path ?? "/")}`);
          return text(await host.navigate(String(a.path ?? "/")));
        case "check_preview": return text(await host.checkPreview(a.path as string | undefined));
        case "console_messages": return text(consoleMessages(a));
        case "network_requests": return text(networkRequests(a));
        case "evaluate": return text(await evaluate(a as Parameters<typeof evaluate>[0]));
        case "wait_for": return text(await waitFor(a));
        case "set_viewport": return text(await setViewport(a as Parameters<typeof setViewport>[0]));
        case "screenshot_site": {
          const shot = await screenshotSite(a as Parameters<typeof screenshotSite>[0]);
          return { content: [{ type: "text", text: shot.text }, ...(shot.image ? [{ type: "image" as const, data: shot.image.data, mimeType: shot.image.mimeType }] : [])] };
        }
        case "web_fetch":
        case "get_web_content":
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

// oxlint-disable-next-line typescript/no-deprecated -- see createBrowserServer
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
