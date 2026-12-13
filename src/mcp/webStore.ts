// Pages the agent fetched or searched, kept whole in this tab for an hour, so a long page needn't
// fill the conversation: web_fetch and web_search hand back a slice and an id, and
// get_web_content reads on or finds text in it. Memory only (nothing is written to disk or the
// guest), at most MAX_ENTRIES pages and MAX_CHARS characters, the oldest dropped first.

export type Stored = { id: string; url: string; title: string; text: string; at: number };

const MAX_ENTRIES = 64;
const MAX_CHARS = 32_000_000;
const TTL_MS = 60 * 60 * 1000;

const pages = new Map<string, Stored>();
let seq = 0;
let chars = 0;

function prune() {
  const now = Date.now();
  for (const [id, p] of pages) {
    if (now - p.at < TTL_MS && pages.size <= MAX_ENTRIES && chars <= MAX_CHARS) break;
    pages.delete(id);
    chars -= p.text.length;
  }
}

/** Keeps a page and returns its id. The same URL's text again keeps the one entry, refreshed. */
export function store(url: string, title: string, text: string): string {
  for (const [id, p] of pages) {
    if (p.url === url && p.text === text) {
      pages.delete(id);
      pages.set(id, { ...p, at: Date.now() });
      return id;
    }
  }
  const id = `w${++seq}`;
  pages.set(id, { id, url, title, text, at: Date.now() });
  chars += text.length;
  prune();
  return id;
}

export function stored(id: string): Stored | undefined {
  prune();
  return pages.get(id.trim());
}

export function storedList(): Stored[] {
  prune();
  return [...pages.values()].reverse();
}

/**
 * Where `find` occurs in `text`, case-insensitively, each with some text around it. When the
 * phrase isn't there whole, the lines holding most of its words (a loose match).
 */
export function findIn(text: string, find: string, around = 300, limit = 12): { at: number; excerpt: string }[] {
  const needle = find.trim().toLowerCase();
  if (!needle) return [];
  const hay = text.toLowerCase();
  const out: { at: number; excerpt: string }[] = [];
  for (let i = hay.indexOf(needle); i >= 0 && out.length < limit; i = hay.indexOf(needle, i + needle.length)) {
    const from = Math.max(0, i - around), to = Math.min(text.length, i + needle.length + around);
    // Overlapping excerpts merge into the one before.
    const prev = out.at(-1);
    if (prev && from < prev.at + prev.excerpt.length) continue;
    out.push({ at: from, excerpt: text.slice(from, to) });
  }
  if (out.length) return out;
  const words = [...new Set(needle.split(/\W+/).filter((w) => w.length > 2))];
  if (!words.length) return [];
  let at = 0;
  const scored = text.split("\n").map((line) => {
    const l = line.toLowerCase();
    const r = { at, line, score: words.filter((w) => l.includes(w)).length };
    at += line.length + 1;
    return r;
  }).filter((r) => r.score >= Math.max(1, Math.ceil(words.length / 2)));
  scored.sort((a, b) => b.score - a.score || a.at - b.at);
  return scored.slice(0, limit).sort((a, b) => a.at - b.at).map((r) => ({ at: r.at, excerpt: r.line.slice(0, around * 2) }));
}
