// figma_frame's pure parts: Figma links, the layout outline (from a hand-written nodes response,
// scripts/fixtures/figma-nodes.json) and matching colours to the project's tokens. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findFigmaUrl, normalizeNodeId, parseFigmaUrl } from "../src/figma/url.ts";
import { describeFrame, hexOf } from "../src/figma/describe.ts";
import { cssColorTokens, matchColors } from "../src/figma/tokens.ts";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/figma-nodes.json", import.meta.url), "utf8"));
const entry = fixture.nodes["12:34"];

test("design and file links, with node-id written with a dash", () => {
  assert.deepEqual(parseFigmaUrl("https://www.figma.com/design/AbC123xyz456/Marketing-site?node-id=12-34&t=x"), { fileKey: "AbC123xyz456", nodeId: "12:34", type: "design" });
  assert.deepEqual(parseFigmaUrl("https://figma.com/file/AbC123xyz456/Old?node-id=12%3A34"), { fileKey: "AbC123xyz456", nodeId: "12:34", type: "file" });
  assert.deepEqual(parseFigmaUrl("figma.com/design/AbC123xyz456"), { fileKey: "AbC123xyz456", nodeId: null, type: "design" });
});

test("a branch link reads the branch's own file", () => {
  assert.deepEqual(parseFigmaUrl("https://www.figma.com/design/AbC123xyz456/branch/BrAnCh987654/Marketing?node-id=1-2"), { fileKey: "BrAnCh987654", nodeId: "1:2", type: "design" });
});

test("prototype, FigJam and embed links", () => {
  assert.equal(parseFigmaUrl("https://www.figma.com/proto/AbC123xyz456/Flow?starting-point-node-id=3-4")?.nodeId, "3:4");
  assert.equal(parseFigmaUrl("https://www.figma.com/board/AbC123xyz456/Retro")?.type, "board");
  const embed = `https://www.figma.com/embed?embed_host=share&url=${encodeURIComponent("https://www.figma.com/design/AbC123xyz456/X?node-id=5-6")}`;
  assert.deepEqual(parseFigmaUrl(embed), { fileKey: "AbC123xyz456", nodeId: "5:6", type: "design" });
});

test("not a Figma file link", () => {
  for (const url of ["https://example.com/design/AbC123xyz456", "https://www.figma.com/community/file/123", "https://www.figma.com/make/AbC123xyz456/App", "https://notfigma.com/design/AbC123xyz456", "javascript:alert(1)", "https://www.figma.com/design/"]) {
    assert.equal(parseFigmaUrl(url), null, url);
  }
});

test("node ids: dashes, encoded colons and instance ids", () => {
  assert.equal(normalizeNodeId("12-34"), "12:34");
  assert.equal(normalizeNodeId("12%3A34"), "12:34");
  assert.equal(normalizeNodeId("I5-6;7-8"), "I5:6;7:8");
  assert.equal(normalizeNodeId("nope"), null);
});

test("a link in a message", () => {
  const found = findFigmaUrl("Can you build this? https://www.figma.com/design/AbC123xyz456/Site?node-id=1-2 thanks");
  assert.equal(found?.url, "https://www.figma.com/design/AbC123xyz456/Site?node-id=1-2");
  assert.equal(found?.link.nodeId, "1:2");
  assert.equal(findFigmaUrl("see figma.com/pricing"), null);
});

test("the outline: auto-layout, sizes, text, instances, graphics", () => {
  const d = describeFrame(entry.document, entry);
  const lines = d.text.split("\n");
  assert.equal(lines[0], 'frame "Pricing" [12:34] 1440×900 col gap 48 pad 96 120 align start/center fill #FFFFFF');
  assert.match(d.text, /^ {2}text "Title" hug×hug \(400×56\) Inter 48\/56 600 \{Heading\/XL\} tracking -1 center #111827 \{Ink\} "Simple pricing"$/m);
  assert.doesNotMatch(d.text, /Remove before launch/, "hidden layers are left out");
  assert.match(d.text, /^ {2}frame "Plans" \[12:40\] fill×hug \(1200×520\) row gap 24$/m);
  assert.match(d.text, /instance "Plan card" \[12:41\] of "Plan card" \(Tier=Pro, Badge=true\) fill×520 \(384×520\) col gap 16 pad 32 fill #2563EB border 1 #E5E7EB radius 16 shadow 0 8 24 #000000\/8%/);
  assert.match(d.text, /^ {6}graphic "Check" \[I12:41;1:2\] 24×24$/m, "an icon is one line");
  assert.doesNotMatch(d.text, /"Vector"/);
  assert.match(d.text, /rectangle "Photo" \[12:42\] fill×520 \(384×520\) fill image radius 16 16 0 0/);
  assert.deepEqual(d.fonts, ["Inter"]);
  assert.equal(d.depth, null);
  assert.equal(d.nodes, 8);
});

test("variable names label colours when the plan gives them", () => {
  const d = describeFrame(entry.document, { ...entry, variables: { "V:brand": "color/brand" } });
  assert.match(d.text, /fill #2563EB \{color\/brand\}/);
  assert.equal(d.colors.find((c) => c.hex === "#2563EB")?.name, "color/brand");
});

test("a frame over budget is cut shallower and says what it hides", () => {
  const full = describeFrame(entry.document, entry).text.length;
  const d = describeFrame(entry.document, entry, Math.floor(full * 0.6));
  assert.ok(d.text.length <= full * 0.6);
  assert.ok(d.depth !== null && d.depth >= 1);
  assert.match(d.text, /… \d+ more inside/);
});

test("a huge frame stays within budget", () => {
  const kids = Array.from({ length: 5000 }, (_, i) => ({ id: `1:${i}`, name: `Row ${i}`, type: "TEXT", characters: "x".repeat(300), style: { fontFamily: "Inter", fontSize: 14 } }));
  const d = describeFrame({ id: "1:0", name: "Big", type: "FRAME", layoutMode: "VERTICAL", children: kids }, {}, 8000);
  assert.ok(d.text.length <= 8100, `${d.text.length}`);
  assert.match(d.text, /more rows left out|more inside/);
});

test("hex with alpha", () => {
  assert.equal(hexOf({ r: 1, g: 0, b: 0, a: 0.5 }), "#FF0000/50%");
  assert.equal(hexOf({ r: 0, g: 0, b: 0 }), "#000000");
});

test("colour tokens from Tailwind's @theme and shadcn's :root, matched by how they look", () => {
  const css = `@import "tailwindcss";
  @theme { --color-brand: oklch(0.546 0.245 262.881); --color-ink: #111827; --font-sans: "Inter", sans-serif; --radius: 8px; }
  :root { --background: 0 0% 100%; --line: var(--color-line, #e5e7eb); }
  @theme inline { --color-background: var(--background); }
  .dark { --background: 222 47% 11%; }`;
  const tokens = cssColorTokens(css);
  const names = tokens.map((t) => t.name);
  assert.ok(names.includes("--color-brand") && names.includes("--color-ink") && names.includes("--background"));
  assert.ok(!names.includes("--font-sans") && !names.includes("--radius"));
  assert.equal(tokens.find((t) => t.name === "--background")?.hex, "#ffffff", "the light value, not .dark's");
  assert.equal(tokens.find((t) => t.name === "--color-background")?.hex, "#ffffff", "var() is followed");
  const d = describeFrame(entry.document, entry);
  const matched = Object.fromEntries(matchColors(d.colors, tokens).map((m) => [m.color.hex, m.token?.name ?? null]));
  assert.equal(matched["#2563EB"], "--color-brand");
  assert.equal(matched["#111827"], "--color-ink");
  assert.ok(["--background", "--color-background"].includes(matched["#FFFFFF"]));
});
