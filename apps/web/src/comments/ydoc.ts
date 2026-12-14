// Comments in a shared session's Y.Doc, so everyone sees them live: the doc's "comments" map
// holds one Y.Map per thread. Its fields are kept one key each (two people resolving and
// replying at once both land), and its replies are a Y.Array, so replies written at the same
// moment in two browsers are both kept.
//
// When a project is shared, its comments join the doc (mergeInto): a thread the doc doesn't
// have goes in whole; one it has keeps the doc's status and gains the replies it lacks. Only the
// owner's tab merges (src/comments/store.ts), as only the owner's project has comments to bring.
import * as Y from "yjs";
import type { Reply, Thread } from "./model";

export type CommentsMap = Y.Map<Y.Map<unknown>>;
export const commentsOf = (doc: Y.Doc): CommentsMap => doc.getMap<Y.Map<unknown>>("comments");

const FIELDS = ["anchor", "author", "text", "at", "status", "resolvedAt", "resolvedBy", "agent"] as const;
/** Plain JSON (no undefined fields, which Yjs can't hold). */
const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

/** The doc's threads, as plain values (src/comments/model.ts sane() checks them after). */
export function threadsIn(map: CommentsMap): unknown[] {
  const out: unknown[] = [];
  map.forEach((m, id) => {
    if (!(m instanceof Y.Map)) return;
    const t: Record<string, unknown> = { id };
    for (const k of FIELDS) { const v = m.get(k); if (v !== undefined) t[k] = v; }
    const r = m.get("replies");
    t.replies = r instanceof Y.Array ? r.toArray() : [];
    out.push(t);
  });
  return out;
}

function threadMap(th: Thread): Y.Map<unknown> {
  const m = new Y.Map<unknown>();
  for (const k of FIELDS) if (th[k] !== undefined) m.set(k, plain(th[k]));
  const r = new Y.Array<Reply>();
  r.push(th.replies.map(plain));
  m.set("replies", r);
  return m;
}

/** Writes one thread: a new one whole, a known one field by field, its replies by id. */
export function putThread(map: CommentsMap, th: Thread) {
  const m = map.get(th.id);
  if (!(m instanceof Y.Map)) { map.set(th.id, threadMap(th)); return; }
  for (const k of FIELDS) {
    const v = th[k];
    if (v === undefined) { if (m.has(k)) m.delete(k); continue; }
    if (JSON.stringify(m.get(k)) !== JSON.stringify(v)) m.set(k, plain(v));
  }
  let r = m.get("replies");
  if (!(r instanceof Y.Array)) { r = new Y.Array<Reply>(); m.set("replies", r); }
  const arr = r as Y.Array<Reply>;
  const keep = new Set(th.replies.map((x) => x.id));
  // Removed ones go (from the end, so the indexes hold), new ones are appended.
  const have = arr.toArray();
  for (let i = have.length - 1; i >= 0; i--) {
    const id = have[i]?.id;
    if (id === undefined || !keep.has(id)) arr.delete(i, 1);
  }
  const known = new Set(have.map((x) => x?.id));
  const add = th.replies.filter((x) => !known.has(x.id));
  if (add.length) arr.push(add.map(plain));
}

export const removeThread = (map: CommentsMap, id: string) => { if (map.has(id)) map.delete(id); };

/** A project's own comments join the doc: new threads whole, known ones gain the replies they lack. */
export function mergeInto(map: CommentsMap, local: Thread[]) {
  for (const th of local) {
    const m = map.get(th.id);
    if (!(m instanceof Y.Map)) { map.set(th.id, threadMap(th)); continue; }
    const r = m.get("replies");
    if (!(r instanceof Y.Array)) continue;
    const known = new Set((r as Y.Array<Reply>).toArray().map((x) => x?.id));
    const add = th.replies.filter((x) => !known.has(x.id));
    if (add.length) (r as Y.Array<Reply>).push(add.map(plain));
  }
}
