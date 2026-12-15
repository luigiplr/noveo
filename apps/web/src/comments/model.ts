// Comments on the preview, as plain values: a thread is a pin on one spot of one page (its
// anchor), the note that started it, the replies under it, and whether it is open or resolved.
// Pure, so scripts/comments.test.mjs can drive it; src/comments/store.ts keeps the threads in
// IndexedDB per project, or in the session's Y.Doc while one is live (src/comments/ydoc.ts).

/** Who wrote it. `id` is this browser's own random id, so "your own" holds across sessions. */
export type Author = { id: string; name: string; color: string | null };

/** Where a pin sits: an element of a page, and a spot inside its box. */
export type Anchor = {
  /** The page's path ("/", "/pricing"). */
  route: string;
  /** A CSS selector from the body (ids where they're stable, else :nth-of-type). */
  selector: string;
  /** Tag name in lower case, and the element's text when it was pinned (spaces collapsed). */
  tag: string;
  text: string;
  /** The spot inside the element's box, as fractions of its width and height. */
  ox: number;
  oy: number;
  /** App-relative source location of the element's JSX, when the source maps say. */
  file?: string;
  line?: number;
  col?: number;
  component?: string;
};

/** The agent as an author: its replies and its own pins (src/tools/comments.ts). */
export const AGENT: Author = { id: "agent", name: "Agent", color: null };

export type Reply = { id: string; author: Author; text: string; at: number };

/** The agent's part: asked to act on it ("working"), then done ("addressed"). */
export type AgentMark = { state: "working" | "addressed"; at: number; by: string };

export type Thread = {
  id: string;
  anchor: Anchor;
  author: Author;
  text: string;
  at: number;
  replies: Reply[];
  status: "open" | "resolved";
  resolvedAt?: number;
  resolvedBy?: string;
  agent?: AgentMark;
};

const MAX_TEXT = 4000;

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const clean = (text: string) => text.trim().slice(0, MAX_TEXT);

export function createThread(anchor: Anchor, author: Author, text: string, now = Date.now(), id = newId()): Thread | null {
  const t = clean(text);
  if (!t) return null;
  return { id, anchor, author, text: t, at: now, replies: [], status: "open" };
}

export function addReply(th: Thread, author: Author, text: string, now = Date.now(), id = newId()): Thread {
  const t = clean(text);
  if (!t) return th;
  return { ...th, replies: [...th.replies, { id, author, text: t, at: now }] };
}

export function resolve(th: Thread, by: string, now = Date.now()): Thread {
  return th.status === "resolved" ? th : { ...th, status: "resolved", resolvedAt: now, resolvedBy: by };
}

/** Reopened: open again, and the agent's mark goes (it may be asked again). */
export function reopen(th: Thread): Thread {
  const { resolvedAt: _a, resolvedBy: _b, agent: _c, ...rest } = th;
  return { ...rest, status: "open" };
}

export const canDelete = (item: { author: Author }, me: string) => item.author.id === me;

/** Removes a reply, only the author's own. */
export function deleteReply(th: Thread, replyId: string, me: string): Thread {
  const r = th.replies.find((x) => x.id === replyId);
  return r && canDelete(r, me) ? { ...th, replies: th.replies.filter((x) => x.id !== replyId) } : th;
}

/** Removes a thread, only the author's own. */
export function deleteThread(list: Thread[], id: string, me: string): Thread[] {
  const th = list.find((x) => x.id === id);
  return th && canDelete(th, me) ? list.filter((x) => x.id !== id) : list;
}

export function markAgent(th: Thread, state: AgentMark["state"] | null, by: string, now = Date.now()): Thread {
  if (!state) { const { agent: _, ...rest } = th; return rest; }
  return { ...th, agent: { state, at: now, by } };
}

/** What a pin shows: resolved wins, then the agent's mark, else open. */
export function stateOf(th: Thread): "open" | "working" | "addressed" | "resolved" {
  if (th.status === "resolved") return "resolved";
  return th.agent?.state ?? "open";
}

export type Filter = { status: "open" | "resolved" | "all"; route: string | null };

/** The list's threads: newest first, by status and (when given) page. */
export function filterThreads(list: Thread[], f: Filter): Thread[] {
  return list
    .filter((t) => (f.status === "all" || t.status === f.status) && (f.route === null || t.anchor.route === f.route))
    .sort((a, b) => b.at - a.at);
}

/** Each thread's number, by when it was made (1 is the first). */
export function numbers(list: Thread[]): Map<string, number> {
  return new Map([...list].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id)).map((t, i) => [t.id, i + 1]));
}

/** The open threads on a page the agent can be asked about (not already being worked on). */
export const fixable = (list: Thread[], route: string) => list.filter((t) => t.status === "open" && t.anchor.route === route && t.agent?.state !== "working");

/** "now", "5m", "3h", "2d", then the date. */
export function ago(at: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 45) return "now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d}d`;
  const date = new Date(at), today = new Date(now);
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(date.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}) });
}

/** Where it points, in a few words: "Hero · app/page.jsx:12", or the tag and its text. */
export function anchorLabel(a: Anchor): string {
  const at = a.file ? `${a.file}${a.line ? `:${a.line}` : ""}` : a.text ? `${a.tag} "${a.text.length > 30 ? `${a.text.slice(0, 30)}…` : a.text}"` : a.tag;
  return a.component ? `${a.component} · ${at}` : at;
}

/** Threads read back from storage or another browser: only well-formed ones, with their text bounded. */
export function sane(v: unknown): Thread[] {
  if (!Array.isArray(v)) return [];
  const str = (x: unknown, n = MAX_TEXT) => (typeof x === "string" ? x.slice(0, n) : "");
  const author = (v: unknown): Author => {
    const a = v as { id?: unknown; name?: unknown; color?: unknown } | null | undefined;
    return { id: str(a?.id, 80), name: str(a?.name, 40), color: typeof a?.color === "string" ? a.color.slice(0, 20) : null };
  };
  const out: Thread[] = [];
  for (const t of v) {
    if (!t || typeof t.id !== "string" || !t.anchor || typeof t.text !== "string") continue;
    const a = t.anchor;
    out.push({
      id: str(t.id, 80),
      anchor: {
        route: str(a.route, 300) || "/", selector: str(a.selector, 2000), tag: str(a.tag, 40), text: str(a.text, 200),
        ox: clamp01(a.ox), oy: clamp01(a.oy),
        ...(typeof a.file === "string" ? { file: str(a.file, 300) } : {}),
        ...(Number.isFinite(a.line) ? { line: a.line } : {}),
        ...(Number.isFinite(a.col) ? { col: a.col } : {}),
        ...(typeof a.component === "string" ? { component: str(a.component, 80) } : {}),
      },
      author: author(t.author),
      text: str(t.text),
      at: Number(t.at) || 0,
      replies: Array.isArray(t.replies) ? t.replies.filter((r: Record<string, unknown> | null) => r && typeof r.id === "string" && typeof r.text === "string").map((r: Record<string, unknown>) => ({ id: str(r.id, 80), author: author(r.author), text: str(r.text), at: Number(r.at) || 0 })) : [],
      status: t.status === "resolved" ? "resolved" : "open",
      ...(t.status === "resolved" && Number.isFinite(t.resolvedAt) ? { resolvedAt: t.resolvedAt } : {}),
      ...(t.status === "resolved" && typeof t.resolvedBy === "string" ? { resolvedBy: str(t.resolvedBy, 80) } : {}),
      ...(t.agent && (t.agent.state === "working" || t.agent.state === "addressed") ? { agent: { state: t.agent.state, at: Number(t.agent.at) || 0, by: str(t.agent.by, 80) } } : {}),
    });
  }
  return out;
}

function clamp01(x: unknown): number {
  const n = Number(x);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.5;
}
