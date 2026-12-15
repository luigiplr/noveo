// Comments on the preview, their pure parts: the thread model, finding a pin's element again
// after the page changed, where a pin lands, the merge into a shared session's Y.Doc, and the
// message a comment becomes for the agent.   node --test scripts/comments.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import {
  addReply, ago, anchorLabel, createThread, deleteReply, deleteThread, filterThreads, fixable, markAgent, numbers, reopen, resolve, sane, stateOf,
} from "../src/comments/model.ts";
import { findElement, normText, offsetIn, placePin, routeOf, selectorOf } from "../src/comments/anchor.ts";
import { commentsOf, mergeInto, putThread, removeThread, threadsIn } from "../src/comments/ydoc.ts";
import { agentMessage } from "../src/comments/prompt.ts";
import { PICK_FILE } from "../src/ui/selection.ts";

const me = { id: "me", name: "", color: null };
const maya = { id: "maya", name: "Maya", color: "#f472b6" };
const anchor = (over = {}) => ({ route: "/", selector: "body > main:nth-of-type(1) > button:nth-of-type(1)", tag: "button", text: "Save", ox: 0.5, oy: 0.5, ...over });

// --- the thread model --------------------------------------------------------------------------
test("a thread starts open with its note; an empty note makes none", () => {
  assert.equal(createThread(anchor(), me, "   "), null);
  const t = createThread(anchor(), me, "  Make it bigger ", 1000, "t1");
  assert.deepEqual(t, { id: "t1", anchor: anchor(), author: me, text: "Make it bigger", at: 1000, replies: [], status: "open" });
});

test("replies, resolve and reopen; reopening drops the agent's mark", () => {
  let t = createThread(anchor(), me, "Hi", 1, "t1");
  t = addReply(t, maya, "On it", 2, "r1");
  assert.equal(addReply(t, maya, "  "), t);
  assert.equal(t.replies.length, 1);
  t = markAgent(t, "addressed", "me", 3);
  assert.equal(stateOf(t), "addressed");
  t = resolve(t, "maya", 4);
  assert.equal(stateOf(t), "resolved");
  assert.equal(t.resolvedBy, "maya");
  t = reopen(t);
  assert.equal(t.status, "open");
  assert.equal(t.agent, undefined);
  assert.equal(t.resolvedAt, undefined);
  assert.equal(stateOf(markAgent(t, "working", "me")), "working");
  assert.equal(markAgent(markAgent(t, "working", "me"), null, "me").agent, undefined);
});

test("only your own thread or reply can be deleted", () => {
  const a = createThread(anchor(), me, "Mine", 1, "a");
  const b = addReply(createThread(anchor(), maya, "Hers", 2, "b"), me, "my reply", 3, "r");
  const list = [a, b];
  assert.equal(deleteThread(list, "b", "me"), list);
  assert.deepEqual(deleteThread(list, "a", "me").map((t) => t.id), ["b"]);
  assert.equal(deleteReply(b, "r", "maya"), b);
  assert.equal(deleteReply(b, "r", "me").replies.length, 0);
});

test("the list filters by status and page, newest first; numbers go by age", () => {
  const t1 = createThread(anchor(), me, "one", 1, "t1");
  const t2 = resolve(createThread(anchor({ route: "/about" }), me, "two", 2, "t2"), "me");
  const t3 = markAgent(createThread(anchor(), me, "three", 3, "t3"), "working", "me");
  const all = [t2, t3, t1];
  assert.deepEqual(filterThreads(all, { status: "open", route: null }).map((t) => t.id), ["t3", "t1"]);
  assert.deepEqual(filterThreads(all, { status: "all", route: "/about" }).map((t) => t.id), ["t2"]);
  assert.deepEqual(filterThreads(all, { status: "resolved", route: "/" }), []);
  assert.deepEqual([...numbers(all)], [["t1", 1], ["t2", 2], ["t3", 3]]);
  // Fix all open: this page's open ones the agent isn't already on.
  assert.deepEqual(fixable(all, "/").map((t) => t.id), ["t1"]);
});

test("times read short", () => {
  const now = Date.UTC(2026, 11, 13, 12);
  assert.equal(ago(now - 10_000, now), "now");
  assert.equal(ago(now - 5 * 60_000, now), "5m");
  assert.equal(ago(now - 3 * 3600_000, now), "3h");
  assert.equal(ago(now - 2 * 86400_000, now), "2d");
  assert.match(ago(now - 30 * 86400_000, now), /Nov|11/);
});

test("threads read back are checked and bounded", () => {
  const good = createThread(anchor({ file: "app/page.jsx", line: 4, component: "Hero" }), me, "ok", 1, "g");
  const out = sane([null, { id: 5 }, { ...good, anchor: { ...good.anchor, ox: 7, oy: "x" }, status: "weird", agent: { state: "nope" }, replies: [{ id: "r", text: "x".repeat(9000), author: { id: "m", name: 3 } }, { bad: 1 }] }]);
  assert.equal(out.length, 1);
  assert.equal(out[0].status, "open");
  assert.equal(out[0].anchor.ox, 1);
  assert.equal(out[0].anchor.oy, 0.5);
  assert.equal(out[0].agent, undefined);
  assert.equal(out[0].replies.length, 1);
  assert.equal(out[0].replies[0].text.length, 4000);
  assert.equal(out[0].replies[0].author.name, "");
  assert.equal(anchorLabel(out[0].anchor), "Hero · app/page.jsx:4");
  assert.equal(anchorLabel(anchor()), 'button "Save"');
  assert.deepEqual(sane("nope"), []);
});

// --- anchors on a page ---------------------------------------------------------------------------
/** A tiny page: just what anchor.ts reads, and a querySelector for the selectors it writes. */
function el(tag, { id = "", text = "", rect = { left: 0, top: 0, width: 100, height: 20 } } = {}, kids = []) {
  const node = {
    tagName: tag.toUpperCase(), id, ownText: text, children: [], parentElement: null, rect,
    get textContent() { return this.ownText + this.children.map((c) => c.textContent).join(""); },
    get previousElementSibling() { const s = this.parentElement?.children ?? []; return s[s.indexOf(this) - 1] ?? null; },
    getBoundingClientRect() { return this.rect; },
  };
  for (const k of kids) add(node, k);
  return node;
}
function add(parent, kid, at = parent.children.length) { kid.parentElement = parent; parent.children.splice(at, 0, kid); return kid; }
const all = (n) => [n, ...n.children.flatMap(all)];
function docOf(body) {
  return {
    querySelectorAll: (tag) => all(body).filter((n) => n.tagName.toLowerCase() === tag),
    querySelector(sel) {
      const steps = sel.split(" > ");
      let cur;
      const first = steps.shift();
      if (first === "body") cur = body;
      else { const [, id] = first.split("#"); cur = all(body).find((n) => n.id === id.replace(/\\/g, "")); }
      for (const s of steps) {
        const m = s.match(/^(\w+):nth-of-type\((\d+)\)$/);
        if (!m || !cur) return null;
        cur = cur.children.filter((c) => c.tagName.toLowerCase() === m[1])[Number(m[2]) - 1] ?? null;
      }
      return cur ?? null;
    },
  };
}

test("a selector runs from the body, or from the nearest stable id", () => {
  const save = el("button", { text: "Save" });
  const body = el("body", {}, [el("header"), el("main", {}, [el("p", { text: "Hi" }), el("button", { text: "Cancel" }), save])]);
  assert.equal(selectorOf(save), "body > main:nth-of-type(1) > button:nth-of-type(2)");
  const inForm = el("input");
  el("body", {}, [el("form", { id: "signup" }, [inForm])]);
  assert.equal(selectorOf(inForm), "form#signup > input:nth-of-type(1)");
  // React's useId ids change from one render to the next: not kept.
  const inRadix = el("span");
  el("body", {}, [el("div", { id: "«r3»" }, [inRadix])]);
  assert.equal(selectorOf(inRadix), "body > div:nth-of-type(1) > span:nth-of-type(1)");
  assert.equal(findElement(docOf(body), { selector: selectorOf(save), tag: "button", text: "Save" }), save);
});

test("a pin finds its element again after the page changed around it", () => {
  const save = el("button", { text: "Save" });
  const main = el("main", {}, [el("button", { text: "Cancel" }), save]);
  const body = el("body", {}, [main]);
  const a = { selector: selectorOf(save), tag: "button", text: normText(save.textContent) };
  // A new button before it: its selector now names another, its text still finds it.
  add(main, el("button", { text: "Back" }), 0);
  assert.equal(findElement(docOf(body), a), save);
  // Its text changed where it stands: still it.
  const body2 = el("body", {}, [el("main", {}, [el("button", { text: "Cancel" }), el("button", { text: "Save changes" })])]);
  assert.equal(findElement(docOf(body2), a)?.textContent, "Save changes");
  // Gone, and nothing like it: detached.
  const body3 = el("body", {}, [el("main", {}, [el("p", { text: "Nothing here" })])]);
  assert.equal(findElement(docOf(body3), a), null);
  // A bad selector doesn't throw.
  assert.equal(findElement({ querySelector() { throw new Error("bad"); }, querySelectorAll: () => [] }, { selector: "][", tag: "p", text: "" }), null);
});

test("of two with the same text, the one nearest its old place wins", () => {
  const second = el("a", { text: "More" });
  const body = el("body", {}, [el("section", {}, [el("a", { text: "More" })]), el("section", {}, [second])]);
  const a = { selector: selectorOf(second), tag: "a", text: "More" };
  add(body.children[1], el("a", { text: "Other" }), 0);
  assert.equal(findElement(docOf(body), a), second);
});

test("the spot in a box, and where its pin lands in the pane", () => {
  assert.deepEqual(offsetIn({ left: 10, top: 10, width: 100, height: 50 }, 60, 35), { ox: 0.5, oy: 0.5 });
  assert.deepEqual(offsetIn({ left: 10, top: 10, width: 100, height: 50 }, -5, 500), { ox: 0, oy: 1 });
  assert.deepEqual(offsetIn({ left: 0, top: 0, width: 0, height: 0 }, 3, 3), { ox: 0.5, oy: 0.5 });
  // A phone view, drawn at half size 200 px from the pane's left.
  const frame = { left: 200, top: 40, scale: 0.5, width: 390, height: 800 };
  assert.deepEqual(placePin(frame, { left: 100, top: 100, width: 40, height: 20 }, 0.5, 0.5), { x: 260, y: 95, inView: true });
  // Scrolled above the viewport: hidden, not detached.
  assert.equal(placePin(frame, { left: 100, top: -300, width: 40, height: 20 }, 0.5, 0.5).inView, false);
  assert.equal(placePin(frame, { left: 0, top: 0, width: 0, height: 0 }, 0.5, 0.5).inView, false);
});

test("routes lose the preview's lane prefix", () => {
  assert.equal(routeOf("/preview"), "/");
  assert.equal(routeOf("/preview/pricing"), "/pricing");
  assert.equal(routeOf("/instant/a/b"), "/a/b");
  assert.equal(routeOf("/previewer"), "/previewer");
});

// --- the shared session's doc ---------------------------------------------------------------------------
function pair() {
  const a = new Y.Doc(), b = new Y.Doc();
  a.on("update", (u, o) => { if (o !== "b") Y.applyUpdate(b, u, "a"); });
  b.on("update", (u, o) => { if (o !== "a") Y.applyUpdate(a, u, "b"); });
  return [a, b];
}
const read = (doc) => sane(threadsIn(commentsOf(doc))).sort((x, y) => x.at - y.at);

test("a thread written in one browser shows in the other, field by field", () => {
  const [a, b] = pair();
  const t = createThread(anchor(), maya, "Hello", 1, "t1");
  putThread(commentsOf(a), t);
  assert.deepEqual(read(b), [t]);
  putThread(commentsOf(b), resolve(read(b)[0], "me", 5));
  assert.equal(read(a)[0].status, "resolved");
  putThread(commentsOf(a), reopen(read(a)[0]));
  assert.equal(read(b)[0].status, "open");
  assert.equal(read(b)[0].resolvedAt, undefined);
  removeThread(commentsOf(b), "t1");
  assert.deepEqual(read(a), []);
});

test("replies written at the same moment in two browsers are both kept", () => {
  const a = new Y.Doc(), b = new Y.Doc();
  const t = createThread(anchor(), maya, "Hello", 1, "t1");
  putThread(commentsOf(a), t);
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  // Offline from each other: each replies, and one resolves.
  putThread(commentsOf(a), addReply(read(a)[0], me, "from a", 2, "ra"));
  putThread(commentsOf(b), resolve(addReply(read(b)[0], maya, "from b", 3, "rb"), "maya", 3));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  for (const d of [a, b]) {
    const [th] = read(d);
    assert.deepEqual(th.replies.map((r) => r.id).sort(), ["ra", "rb"]);
    assert.equal(th.status, "resolved");
  }
  // Deleting a reply removes just that one.
  putThread(commentsOf(a), deleteReply(read(a)[0], "ra", "me"));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  assert.deepEqual(read(b)[0].replies.map((r) => r.id), ["rb"]);
});

test("a shared project's comments join the doc without losing the doc's own", () => {
  const doc = new Y.Doc();
  const map = commentsOf(doc);
  const known = createThread(anchor(), me, "Known", 1, "k");
  putThread(map, resolve(addReply(known, maya, "doc reply", 2, "r-doc"), "maya", 3));
  const local = [
    addReply(known, me, "local reply", 4, "r-local"), // the same thread, with a reply the doc lacks
    createThread(anchor({ route: "/about" }), me, "New", 5, "n"),
  ];
  mergeInto(map, local);
  mergeInto(map, local); // twice changes nothing
  const out = read(doc);
  assert.deepEqual(out.map((t) => t.id), ["k", "n"]);
  assert.deepEqual(out[0].replies.map((r) => r.id), ["r-doc", "r-local"]);
  assert.equal(out[0].status, "resolved"); // the doc's status stands
  assert.equal(out[1].anchor.route, "/about");
});

// --- handed to the agent ----------------------------------------------------------------------------
test("a comment becomes a message with its spot as a chip", () => {
  const t = addReply(createThread(anchor({ file: "app/page.jsx", line: 12, col: 5, component: "Hero" }), maya, "Make it bigger", 1, "t"), me, "And blue", 2, "r");
  const one = agentMessage([t], (id, name) => (id === "me" ? "You" : name));
  assert.equal(one.text, "Fix this comment on /: Make it bigger");
  assert.equal(one.files.length, 1);
  assert.ok(one.files[0].name.startsWith(PICK_FILE));
  assert.equal(one.files[0].name, `${PICK_FILE}Comment on Hero · app/page.jsx:12`);
  assert.match(one.files[0].text, /Source: app\/page\.jsx:12:5/);
  assert.match(one.files[0].text, /Comment \(Maya\): Make it bigger/);
  assert.match(one.files[0].text, /Reply \(You\): And blue/);
  const two = agentMessage([t, createThread(anchor(), me, "Fix spacing", 3, "u")]);
  assert.equal(two.text, "Fix these 2 comments on /. Each one's note says where it is.");
  assert.match(two.files[1].name, /Comment 2 on button/);
  assert.match(two.files[1].text, /Source: unknown/);
  // Its number and id, so the agent can answer on it (reply_to_comment).
  assert.match(one.files[0].text, /Comment: \(id t\)/);
  const numbered = agentMessage([t], undefined, () => 4);
  assert.match(numbered.files[0].text, /Comment: #4 \(id t\)/);
  assert.match(numbered.files[0].text, /reply_to_comment/);
});
