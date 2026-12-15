// The agent's side of comments (src/comments/): read the pins people left on the preview, answer
// one and mark it addressed, and pin a note of its own on an element of the page it shows.
// In a shared session the writes land in the session's doc, so everyone sees them.
import type { HostTool } from "./types";
import { previewFrame } from "@/ui/factory";
import { anchorLabel, filterThreads, numbers, stateOf, type Anchor } from "@/comments/model";
import { agentPost, agentReply, getComments, nameOf, startComments, threadByRef } from "@/comments/store";
import { normText, routeOf, selectorOf } from "@/comments/anchor";

const str = (v: unknown) => (typeof v === "string" ? v : "");

const listComments: HostTool = {
  name: "list_comments",
  description: "Lists the comments people pinned on the preview's pages: each one's number, id, state, page, source file:line (when known), element, note and replies. Open ones by default.",
  idempotent: true,
  inputSchema: {
    type: "object",
    properties: {
      status: { type: "string", enum: ["open", "resolved", "all"], description: "Which to list. Default open." },
      route: { type: "string", description: "Only this page, e.g. \"/pricing\"." },
    },
  },
  async execute(input) {
    startComments();
    const i = (input ?? {}) as { status?: unknown; route?: unknown };
    const status = i.status === "resolved" || i.status === "all" ? i.status : "open";
    const all = getComments().threads;
    const list = filterThreads(all, { status, route: str(i.route) || null });
    if (!list.length) return status === "open" ? "No open comments." : "No comments match.";
    const n = numbers(all);
    return list.map((t) => {
      const a = t.anchor;
      return [
        `#${n.get(t.id)} (id ${t.id}) · ${stateOf(t)} · ${a.route} · ${anchorLabel(a)}`,
        `  Element: ${a.tag}${a.text ? ` "${a.text}"` : ""} · ${a.selector}`,
        `  ${nameOf(t.author.id, t.author.name)}: ${t.text}`,
        ...t.replies.map((r) => `  ${nameOf(r.author.id, r.author.name)}: ${r.text}`),
      ].join("\n");
    }).join("\n\n");
  },
};

const replyToComment: HostTool = {
  name: "reply_to_comment",
  description: "Answers a comment on the preview, by its number or id. addressed: true marks it done once the app is changed (the person resolves it). Reply to ask a question when the comment is unclear.",
  idempotent: false,
  writes: true,
  inputSchema: {
    type: "object",
    properties: {
      comment: { type: "string", description: "Its number (\"3\") or id." },
      text: { type: "string", description: "One or two lines: what changed, or the question." },
      addressed: { type: "boolean", description: "The app now does what the comment asked." },
    },
    required: ["comment"],
  },
  async execute(input) {
    startComments();
    const i = (input ?? {}) as { comment?: unknown; text?: unknown; addressed?: unknown };
    const th = threadByRef(String(i.comment ?? ""));
    if (!th) return "No comment with that number or id. list_comments shows them.";
    const text = str(i.text), addressed = i.addressed === true;
    if (!text.trim() && !addressed) return "Give text, addressed: true, or both.";
    agentReply(th.id, text, addressed);
    return addressed ? "Replied and marked addressed." : "Replied.";
  },
};

/** The page element a note goes on: by selector, else the smallest element showing that text. */
function findTarget(doc: Document, selector: string, text: string): Element | null {
  if (selector) {
    try { const el = doc.querySelector(selector); if (el) return el; } catch { /* not a selector */ }
  }
  const want = normText(text).toLowerCase();
  if (!want || !doc.body) return null;
  let best: Element | null = null;
  for (const el of Array.from(doc.body.querySelectorAll("*"))) {
    if (/^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT)$/.test(el.tagName)) continue;
    if (!normText(el.textContent).toLowerCase().includes(want)) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    // Later matches are inside earlier ones (document order): the innermost wins.
    best = el;
  }
  return best;
}

const addComment: HostTool = {
  name: "add_comment",
  description: "Pins a note on an element of the page the preview shows, for the person to see: point at something you changed, or ask about it. Find the element by CSS selector or by text it shows.",
  idempotent: false,
  writes: true,
  inputSchema: {
    type: "object",
    properties: {
      text: { type: "string", description: "The note, one or two lines." },
      selector: { type: "string", description: "A CSS selector on the page." },
      find: { type: "string", description: "Text the element shows, when there's no good selector." },
    },
    required: ["text"],
  },
  async execute(input) {
    startComments();
    const i = (input ?? {}) as { text?: unknown; selector?: unknown; find?: unknown };
    const text = str(i.text);
    if (!text.trim()) return "The note is empty.";
    const f = previewFrame();
    let doc: Document | null = null;
    try { doc = f?.iframe.contentDocument ?? null; } catch { doc = null; }
    if (!doc?.body) return "The preview has no page to pin on (or it's a WordPress site, which runs on another origin).";
    const el = findTarget(doc, str(i.selector), str(i.find));
    if (!el) return "No element on this page matches. get_window_state shows what's there.";
    const anchor: Anchor = {
      route: routeOf(doc.location.pathname), selector: selectorOf(el), tag: el.tagName.toLowerCase(), text: normText(el.textContent),
      // Near the top right corner, where a pin covers the least of it.
      ox: 0.96, oy: 0.04,
    };
    const src = await Promise.race([
      import("@/comments/pageSource").then((m) => m.sourceOfElement(el)).catch(() => ({})),
      new Promise<Record<string, never>>((r) => setTimeout(() => r({}), 3000)),
    ]);
    const th = agentPost({ ...anchor, ...src }, text);
    if (!th) return "Couldn't add it.";
    return `Pinned #${numbers(getComments().threads).get(th.id)} on ${anchorLabel(th.anchor)}.`;
  },
};

export const commentTools: HostTool[] = [listComments, replyToComment, addComment];
