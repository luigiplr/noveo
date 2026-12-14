// web_fetch and web_search: the agent reads the public web with the tab's own fetch
// (src/net.ts: no relay, no proxy, nobody else's servers). So only sites that allow browser
// requests (CORS) can be read; for the rest the tool says so plainly. Served by the
// v0id-browser MCP server (browserServer.ts), so the Chat and the terminal share them.
//
// - web_fetch: a GET (the browser follows redirects; the final URL is checked), a 5 MB cap,
//   then HTML through Readability and Turndown to markdown; JSON and text as they come; an
//   image (or a page's og:image) resized for the model to look at.
// - web_search: webSearch.ts (Exa's free hosted search first; see there).
// - GitHub links (webGithub.ts): a repo is copied into Linux, an issue or PR becomes one
//   document, a file is read raw. PDFs are read to text in the tab (pdfText.ts).
// - Every page read is kept whole for the session (webStore.ts): the reply is a slice and an
//   id, and get_web_content reads on or finds text in it.
//
// Only public hosts: the guest's own server is reached by check_preview and the browser tools.
import type { CallToolResult, Tool } from "@modelcontextprotocol/server";
import { BlockedByBrowser, blockedLine, netFetch } from "@/net";
import { findIn, store, stored, storedList } from "./webStore";
import { isPdf, pdfText, scaleImage } from "./webWorker";
const MAX_BYTES = 5 * 2 ** 20;
/** PDFs run larger than pages. */
const MAX_PDF_BYTES = 40 * 2 ** 20;
const TIMEOUT_MS = 25_000;
const DEFAULT_CHARS = 20_000;
/** Longest side of an image handed to the model (Claude's own sweet spot). */
const IMAGE_SIDE = 1568;

export const WEB_TOOLS: Tool[] = [
  {
    name: "web_fetch",
    description:
      "GET a public http(s) URL from the browser tab and return its final URL, status, content type and body. Only sites that allow browser requests (CORS) can be read: many APIs, raw.githubusercontent.com, GitHub's API, npm's registry, some docs sites; for the rest it says the host blocks the tab. HTML comes back as markdown of the main content (Readability, then Turndown); format \"text\" gives plain text, \"html\" the raw page. JSON and plain text come back as they are; a PDF as its text, page by page. format \"image\" returns an image to look at: an image URL itself, or for a web page its preview image (og:image). GitHub: a repo URL (or /tree/<ref>/<dir>) copies the repo into Linux under ~/repos to read with your file tools; an issue or pull request URL returns the whole thread (and a PR's changed files); a /blob/ URL returns the raw file. The whole body is kept for the session under an id (w1, w2…): long bodies are cut at max_chars, so read on with get_web_content (or offset). Private, loopback and tailnet hosts are refused (use check_preview and get_window_state for the app).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        url: { type: "string", description: "Absolute http(s) URL." },
        format: { type: "string", enum: ["markdown", "text", "html", "image"], description: "How to return an HTML page. Default markdown. Image URLs always come back as images." },
        max_chars: { type: "integer", minimum: 500, maximum: 100_000, description: `Characters of body to return. Default ${DEFAULT_CHARS}.` },
        offset: { type: "integer", minimum: 0, description: "Start this many characters into the converted body (to read past a cut). Default 0." },
        force_clone: { type: "boolean", description: "A GitHub repo over 350 MB is described, not copied; true copies it anyway (slow)." },
      },
      required: ["url"],
    },
    annotations: { title: "Fetch a web page", readOnlyHint: true, openWorldHint: true },
  },
  {
    name: "get_web_content",
    description: "Read a page web_fetch or web_search already got, by its id (w1, w2…), without fetching it again: the next part (offset, max_chars), or where some text occurs in it (find: case-insensitive, with the text around each match and its offset; when the phrase isn't there whole, the lines with most of its words). No id lists what is kept. Pages are kept for an hour in this tab.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        id: { type: "string", description: "The page's id, from web_fetch or web_search. Omit to list the kept pages." },
        find: { type: "string", description: "Text to look for in the page." },
        offset: { type: "integer", minimum: 0, description: "Start this many characters in. Default 0." },
        max_chars: { type: "integer", minimum: 500, maximum: 100_000, description: `Characters to return. Default ${DEFAULT_CHARS}.` },
      },
    },
    annotations: { title: "Read a fetched page", readOnlyHint: true },
  },
  {
    name: "search_docs",
    description: "Search framework and library docs, indexed in the tab. Without source it searches the ones for this project's kind (the prompt lists them); source picks any one. Returns the best sections with their URLs and text (Tailwind: titles and links only; web_fetch the URL to read it). Use it first for how-to and API questions about these.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        query: { type: "string", description: "What to look up, e.g. \"server actions revalidatePath\" or \"container queries\"." },
        source: { type: "string", enum: ["nextjs", "react", "shadcn", "radix", "drizzle", "supabase", "tailwind", "astro", "svelte", "sveltekit", "nuxt", "vite", "react-router", "expo"], description: "Only this library's docs. Default: the ones for this project's kind." },
        limit: { type: "integer", minimum: 1, maximum: 10, description: "Sections to return. Default 5." },
      },
      required: ["query"],
    },
    annotations: { title: "Search the docs", readOnlyHint: true },
  },
  {
    name: "web_search",
    description: "Search the web; returns title, url and an excerpt per result. Use it when you need a page and have no URL (search_docs is quicker for the frameworks and libraries it covers). Several queries at once go in queries. include_content also reads the top results' pages and keeps them (ids for get_web_content), so you needn't web_fetch them one by one.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        query: { type: "string", description: "Search query." },
        queries: { type: "array", items: { type: "string" }, maxItems: 6, description: "Several searches in one call, instead of query; three run at a time." },
        limit: { type: "integer", minimum: 1, maximum: 20, description: "Results per query. Default 8." },
        domains: { type: "array", items: { type: "string" }, maxItems: 10, description: "Only these sites, e.g. [\"nextjs.org\"]; a leading - leaves a site out, e.g. [\"-pinterest.com\"]." },
        recency: { type: "string", enum: ["day", "week", "month", "year"], description: "Only results from this recent period, where the search service can tell." },
        include_content: { type: "boolean", description: "Also read the top 3 results of each query as pages, keep them, and return the start of each. Default false." },
      },
    },
    annotations: { title: "Search the web", readOnlyHint: true, openWorldHint: true },
  },
];

export const WEB_TOOL_NAMES = new Set(WEB_TOOLS.map((t) => t.name));

/** Runs web_fetch, search_docs or web_search. Throws with a message the model can act on. */
export async function callWebTool(name: string, a: Record<string, unknown>): Promise<CallToolResult> {
  if (name === "web_fetch") return webFetch(String(a.url ?? ""), a);
  if (name === "search_docs") {
    const { searchDocs } = await import("./docsSearch");
    return { content: [{ type: "text", text: await searchDocs(String(a.query ?? ""), a.source ? String(a.source) : undefined, Number(a.limit ?? 5)) }] };
  }
  if (name === "web_search") {
    const { webSearches } = await import("./webSearch");
    const queries = (Array.isArray(a.queries) ? a.queries.map(String) : []).concat(a.query ? [String(a.query)] : []).map((q) => q.trim()).filter(Boolean);
    if (!queries.length) throw new Error("give a query (or queries)");
    const text = await webSearches(queries, {
      limit: Number(a.limit ?? 8),
      domains: Array.isArray(a.domains) ? a.domains.map(String) : [],
      recency: ["day", "week", "month", "year"].includes(String(a.recency)) ? (a.recency as "day" | "week" | "month" | "year") : undefined,
      content: a.include_content === true ? readForSearch : undefined,
    });
    return { content: [{ type: "text", text }] };
  }
  if (name === "get_web_content") return getWebContent(a);
  throw new Error(`unknown_tool: ${name}`);
}

// --- Fetching ------------------------------------------------------------------------------

/** Why a URL may not be fetched, or null. */
export function refuseUrl(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return `not an absolute URL: ${raw}`; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return `only http and https URLs (got ${u.protocol})`;
  if (u.username || u.password) return "URLs with credentials are refused";
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  const why = "private, loopback and tailnet hosts are refused (the app itself: use check_preview / get_window_state)";
  if (!host.includes(".") && !host.startsWith("[")) return why;
  if (/(^|\.)(localhost|local|internal|lan|home\.arpa|ts\.net|onion)$/.test(host)) return why;
  const v4 = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/)?.slice(1).map(Number);
  if (v4 && privateV4(v4)) return why;
  if (host.startsWith("[")) {
    const v6 = host.slice(1, -1);
    if (v6 === "::" || v6 === "::1" || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6)) return why;
    const mapped = v6.match(/^::ffff:(\d+)\.(\d+)\.(\d+)\.(\d+)$/)?.slice(1).map(Number);
    if (mapped && privateV4(mapped)) return why;
    if (v6.startsWith("::ffff:")) return why; // the hex form of a mapped v4: not worth parsing
  }
  return null;
}
function privateV4(ip: number[]) {
  const a = ip[0]!, b = ip[1]!; // four parts: the callers matched them
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19)) || (a === 192 && b === 0);
}

type Fetched = { url: string; status: number; type: string; bytes: Uint8Array; truncated: boolean };

/** GET with the tab's fetch. The browser follows redirects itself; where it ended up is checked too. */
async function get(url: string, accept: string): Promise<Fetched> {
  const why = refuseUrl(url);
  if (why) throw new Error(why);
  let res: Response;
  try {
    // Accept is the only header: anything else would make the browser ask the site first (a preflight).
    res = await netFetch(url, { headers: { accept }, credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    if (err instanceof BlockedByBrowser) {
      throw new Error(`${blockedLine(url, err)} Or try the project's GitHub repo, npm package, or search_docs.`, { cause: err });
    }
    if ((err as Error)?.name === "TimeoutError") throw new Error(`${url} took over ${TIMEOUT_MS / 1000} s`, { cause: err });
    throw err;
  }
  const final = res.headers.get("x-v0id-final-url") || res.url || url;
  const whyFinal = final !== url ? refuseUrl(final) : null;
  if (whyFinal) { void res.body?.cancel().catch(() => {}); throw new Error(`redirected to ${final}: ${whyFinal}`); }
  const type = res.headers.get("content-type") ?? "";
  const { bytes, truncated } = await readCapped(res, /pdf/i.test(type) || /\.pdf($|\?)/i.test(final) ? MAX_PDF_BYTES : MAX_BYTES);
  return { url: final, status: res.status, type, bytes, truncated };
}

async function readCapped(res: Response, cap: number): Promise<{ bytes: Uint8Array; truncated: boolean }> {
  if (!res.body) return { bytes: new Uint8Array(), truncated: false };
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  let truncated = false;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    parts.push(value);
    size += value.length;
    if (size > cap) { truncated = true; void reader.cancel().catch(() => {}); break; }
  }
  const out = new Uint8Array(Math.min(size, cap));
  let at = 0;
  for (const p of parts) { const n = Math.min(p.length, out.length - at); out.set(p.subarray(0, n), at); at += n; if (at >= out.length) break; }
  return { bytes: out, truncated };
}

function decode(f: Fetched): string {
  const charset = f.type.match(/charset=["']?([\w-]+)/i)?.[1];
  try { return new TextDecoder(charset || "utf-8").decode(f.bytes); } catch { return new TextDecoder().decode(f.bytes); }
}

const isHtml = (type: string, body: string) => /html|xml\+xhtml/i.test(type) || (!type && /^\s*<(!doctype html|html)/i.test(body));
const isImage = (type: string) => /^image\//i.test(type);

const maxCharsOf = (a: Record<string, unknown>) => Math.max(500, Math.min(100_000, Number(a.max_chars ?? DEFAULT_CHARS) || DEFAULT_CHARS));

/** A kept page's slice, with where it is and how to read on. */
function slice(id: string, text: string, offset: number, maxChars: number, head: string[]): string {
  const total = text.length;
  const part = text.slice(offset, offset + maxChars);
  head.push(`Stored as ${id} (${total} characters).`);
  if (offset + maxChars < total) head.push(`Note: characters ${offset}-${offset + part.length} of ${total}; get_web_content with id ${id} and offset ${offset + part.length} reads on, or find looks for text in it.`);
  else if (offset) head.push(`Note: characters ${offset}-${total} of ${total}.`);
  return `${head.join("\n")}\n\n${part}`;
}

/** A GitHub repo, issue or PR (webGithub.ts), or null when the URL is none of those. */
async function github(url: string, a: Record<string, unknown>, offset: number, maxChars: number): Promise<CallToolResult | string | null> {
  const gh = await import("./webGithub");
  const t = gh.githubTarget(url);
  if (!t) return null;
  if (t.kind === "blob") return gh.rawUrl(t);
  const doc = t.kind === "repo" ? await gh.copyRepo(t, a.force_clone === true) : await gh.issueMarkdown(t);
  const id = store(url, doc.title, doc.text);
  return { content: [{ type: "text", text: slice(id, doc.text, offset, maxChars, [`URL: ${url}`, `Title: ${doc.title}`]) }] };
}

async function webFetch(url: string, a: Record<string, unknown>): Promise<CallToolResult> {
  const format = (["markdown", "text", "html", "image"].includes(String(a.format)) ? a.format : "markdown") as "markdown" | "text" | "html" | "image";
  const maxChars = maxCharsOf(a);
  const offset = Math.max(0, Number(a.offset ?? 0) || 0);
  if (format !== "image") {
    const gh = await github(url, a, offset, maxChars);
    if (gh && typeof gh !== "string") return gh;
    if (gh) url = gh;
  }
  const accept = format === "image" ? "image/avif,image/webp,image/png,image/*;q=0.9,text/html;q=0.5,*/*;q=0.1" : "text/html,application/xhtml+xml,application/json;q=0.9,text/*;q=0.8,*/*;q=0.5";
  const f = await get(url, accept);
  const head = [`URL: ${f.url}`, `Status: ${f.status}`, `Content-Type: ${f.type || "unknown"}`];
  if (f.truncated) head.push(`Note: the body was over ${MAX_BYTES / 2 ** 20} MB and was cut there.`);

  if (isImage(f.type)) return image(f, head);
  if (isPdf(f.type, f.bytes)) {
    if (f.truncated) throw new Error(`${f.url} is a PDF over ${MAX_PDF_BYTES / 2 ** 20} MB, too big to read here`);
    const pdf = await pdfText(f.bytes);
    if (pdf.title) head.push(`Title: ${pdf.title}`);
    head.push(`PDF: ${pdf.pages} pages, read as text${pdf.text.replace(/--- Page \d+ ---|\s/g, "").length < 40 ? " (almost no text: probably scanned images)" : ""}.`);
    return { content: [{ type: "text", text: slice(store(f.url, pdf.title ?? f.url, pdf.text), pdf.text, offset, maxChars, head) }] };
  }
  const body = decode(f);
  const html = isHtml(f.type, body);

  if (format === "image") {
    if (!html) throw new Error(`${f.url} is ${f.type || "not an image"}, not an image or a web page`);
    const doc = parseHtml(body, f.url);
    const src = ["meta[property='og:image']", "meta[name='twitter:image']", "meta[property='og:image:url']"]
      .map((s) => doc.querySelector(s)?.getAttribute("content"))
      .find(Boolean);
    if (!src) throw new Error(`${f.url} is a web page with no preview image (og:image). Fetch it as markdown, or ask the user for a screenshot.`);
    const ogUrl = new URL(src, f.url).href;
    const img = await get(ogUrl, accept).catch((err) => { throw new Error(`the page's preview image ${ogUrl} could not be read: ${err.message}`); });
    if (!isImage(img.type)) throw new Error(`the page's og:image ${img.url} is ${img.type || "not an image"}`);
    return image(img, [...head, `Image: the page's preview image (og:image), not a render of the page.`]);
  }

  let text = body, title = "";
  if (html && format !== "html") {
    const doc = parseHtml(body, f.url);
    title = doc.title.trim();
    if (title) head.push(`Title: ${title}`);
    text = format === "markdown" ? await toMarkdown(doc) : await toText(doc);
    if (looksClientRendered(doc, text)) head.push("Note: this page looks built by JavaScript in the browser (little text, an empty app root or a noscript notice), so its content is probably missing here. Look for its source (GitHub), an API, or search_docs.");
  }
  const id = store(f.url, title || f.url, text);
  return { content: [{ type: "text", text: slice(id, text, offset, maxChars, head) }], ...(f.status >= 400 ? { isError: true } : {}) };
}

/** web_search's include_content: one result read as a page and kept; its id and opening. */
async function readForSearch(url: string): Promise<{ id: string; title: string; text: string }> {
  const r = await webFetch(url, { max_chars: 500 });
  const first = r.content[0];
  const id = first?.type === "text" ? first.text.match(/Stored as (w\d+)/)?.[1] : undefined;
  const page = id ? stored(id) : undefined;
  if (!page) throw new Error(`${url} could not be read`);
  return { id: page.id, title: page.title, text: page.text };
}

function getWebContent(a: Record<string, unknown>): CallToolResult {
  const id = String(a.id ?? "").trim();
  if (!id) {
    const all = storedList();
    const text = all.length ? all.map((p) => `${p.id}  ${p.title}\n    ${p.url} (${p.text.length} characters)`).join("\n") : "Nothing kept yet: web_fetch or web_search with include_content keeps pages here.";
    return { content: [{ type: "text", text }] };
  }
  const page = stored(id);
  if (!page) throw new Error(`no page ${id} is kept (they are kept for an hour in this tab); web_fetch the URL again`);
  const head = [`URL: ${page.url}`, `Title: ${page.title}`];
  const find = String(a.find ?? "").trim();
  if (find) {
    const hits = findIn(page.text, find);
    if (!hits.length) return { content: [{ type: "text", text: `${head.join("\n")}\n\n"${find}" isn't in ${id} (${page.text.length} characters).` }] };
    return { content: [{ type: "text", text: `${head.join("\n")}\n\n${hits.length} place${hits.length > 1 ? "s" : ""} in ${id}:\n\n${hits.map((h) => `@ offset ${h.at}:\n${h.excerpt}`).join("\n\n---\n\n")}` }] };
  }
  return { content: [{ type: "text", text: slice(page.id, page.text, Math.max(0, Number(a.offset ?? 0) || 0), maxCharsOf(a), head) }] };
}

/** An empty shell that a script fills in: little text, an empty #root/#app/#__next, or a "enable JavaScript" noscript. */
function looksClientRendered(doc: Document, text: string): boolean {
  if (text.replace(/\s+/g, " ").trim().length > 600) return false;
  const root = doc.querySelector("#root, #app, #__next, #__nuxt, #svelte, [data-reactroot], app-root");
  const emptyRoot = !!root && (root.textContent ?? "").trim().length < 40;
  const noscript = [...doc.querySelectorAll("noscript")].some((n) => /enable javascript|requires javascript|javascript (is )?(disabled|required)/i.test(n.textContent ?? ""));
  return emptyRoot || noscript || doc.querySelectorAll("script[src]").length > 0;
}

function parseHtml(html: string, url: string): Document {
  const doc = new DOMParser().parseFromString(html, "text/html");
  // Relative links and images resolve against the page, not against this tab.
  const base = doc.createElement("base");
  base.href = url;
  doc.head.prepend(base);
  return doc;
}

async function toMarkdown(doc: Document): Promise<string> {
  const [{ Readability }, { default: Turndown }, { gfm }] = await Promise.all([
    import("@mozilla/readability"), import("turndown"), import("turndown-plugin-gfm"),
  ]);
  const article = new Readability(withBareCode(doc), { charThreshold: 200 }).parse();
  const td = new Turndown({ headingStyle: "atx", codeBlockStyle: "fenced", bulletListMarker: "-" });
  td.use(gfm);
  // "svg" isn't an HTML tag name to Turndown's types, but its filter matches it like the rest.
  td.remove(["script", "style", "noscript", "iframe", "svg", "canvas", "form"] as Parameters<typeof td.remove>[0]);
  // Code blocks keep their language (class="language-js") when the site marks it.
  td.addRule("fencedLang", {
    filter: (n) => n.nodeName === "PRE" && !!n.querySelector("code"),
    replacement: (_c, n) => {
      const code = (n).querySelector("code")!;
      const lang = (code.className.match(/(?:language|lang)-([\w+-]+)/) ?? [])[1] ?? "";
      return `\n\n\`\`\`${lang}\n${code.textContent?.replace(/\n$/, "") ?? ""}\n\`\`\`\n\n`;
    },
  });
  if (article?.content) {
    const md = td.turndown(article.content).trim();
    return article.title && !md.startsWith("# ") ? `# ${article.title}\n\n${md}` : md;
  }
  for (const el of doc.querySelectorAll("nav, header, footer, aside")) el.remove();
  return td.turndown(doc.body ?? doc.documentElement).trim();
}

/**
 * A copy of the page where each code block stands alone: docs sites wrap a <pre> in boxes with
 * copy buttons and icons, which Readability takes for clutter and drops with the code.
 */
function withBareCode(doc: Document): Document {
  const copy = doc.cloneNode(true) as Document;
  for (const el of copy.querySelectorAll("button, svg, [role='tablist']")) el.remove();
  for (const pre of copy.querySelectorAll("pre")) {
    let box: Element = pre;
    const len = (pre.textContent ?? "").length;
    while (box.parentElement && box.parentElement !== copy.body && box.parentElement.querySelectorAll("pre").length === 1
      && (box.parentElement.textContent ?? "").length < len + 120) box = box.parentElement;
    if (box !== pre) box.replaceWith(pre);
  }
  return copy;
}

async function toText(doc: Document): Promise<string> {
  const { Readability } = await import("@mozilla/readability");
  const article = new Readability(doc.cloneNode(true) as Document).parse();
  const text = article?.textContent ?? doc.body?.textContent ?? "";
  return text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** An image result, scaled down to IMAGE_SIDE on its longest side. */
async function image(f: Fetched, head: string[]): Promise<CallToolResult> {
  if (f.truncated) throw new Error(`${f.url} is an image over ${MAX_BYTES / 2 ** 20} MB`);
  const type = f.type.split(";")[0]!.trim().toLowerCase();
  if (type !== "image/svg+xml") {
    const s = await scaleImage(f.bytes, type, IMAGE_SIDE).catch(() => { throw new Error(`${f.url}: ${type} could not be decoded as an image`); });
    head.push(`Image: ${s.width}x${s.height}${s.width < s.from[0] ? ` (scaled from ${s.from[0]}x${s.from[1]})` : ""}, ${s.mimeType}`);
    return { content: [{ type: "text", text: head.join("\n") }, { type: "image", data: s.data, mimeType: s.mimeType }] };
  }
  const blob = new Blob([f.bytes as BlobPart], { type });
  let src: ImageBitmap | HTMLImageElement;
  if (type === "image/svg+xml") {
    // createImageBitmap does not take SVG; an <img> draws it (scripts in an SVG image never run).
    const el = new Image();
    const u = URL.createObjectURL(blob);
    try {
      el.src = u;
      await el.decode();
    } finally {
      URL.revokeObjectURL(u);
    }
    src = el;
  } else {
    try { src = await createImageBitmap(blob); } catch { throw new Error(`${f.url}: ${String(type)} could not be decoded as an image`); }
  }
  const w = src.width || 1024, h = src.height || 1024;
  const scale = Math.min(1, IMAGE_SIDE / Math.max(w, h));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
  canvas.getContext("2d")!.drawImage(src, 0, 0, canvas.width, canvas.height);
  if ("close" in src) src.close();
  const out = /png|gif|svg/.test(type) ? "image/png" : "image/jpeg";
  const png = await canvas.convertToBlob(out === "image/png" ? { type: out } : { type: out, quality: 0.85 });
  const data = await base64(png);
  head.push(`Image: ${canvas.width}x${canvas.height}${scale < 1 ? ` (scaled from ${w}x${h})` : ""}, ${out}`);
  return { content: [{ type: "text", text: head.join("\n") }, { type: "image", data, mimeType: out }] };
}

async function base64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
