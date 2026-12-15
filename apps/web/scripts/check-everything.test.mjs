// Check everything: the three results merged into one report, grouped and sorted worst first.
//   node --test scripts/check-everything.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { countLine, fixItem, formatChecks, mergeChecks } from "../src/checks/report.ts";

const code = { ok: true, value: {
  ran: ["tsc", "oxlint"],
  skipped: [],
  problems: [
    { source: "oxlint", severity: "warning", message: "'x' is unused (eslint(no-unused-vars))", file: "app/page.tsx", line: 2, col: 7 },
    { source: "tsc", severity: "error", message: "TS2322: Type 'string' is not assignable.\nDetails here.", file: "app/page.tsx", line: 3, col: 5 },
  ],
} };
const finding = (level, title, file) => ({ check: "secret", level, title, detail: "Why it matters.", fix: "Move it.", ...(file ? { file, line: 1 } : {}) });
const security = { ok: true, value: { findings: [finding("note", "A note"), finding("must", "Key in the browser", "app/x.ts"), finding("must", "Another key", "app/a.ts")], ran: [], skipped: ["Supabase"], files: 3, at: 0 } };
const violation = (id, impact) => ({ id, impact, help: `${id} help`, helpUrl: `https://dequeuniversity.com/rules/axe/${id}`, nodes: [{ target: ["main", "img"], failureSummary: "Fix any of the following:\n  Element has no alt" }] });
const access = { ok: true, value: { route: "/about", violations: [violation("region", "moderate"), violation("image-alt", "critical"), violation("tabindex", "minor")] } };

test("groups go worst first, then by how much they hold, items worst first in each", () => {
  const m = mergeChecks({ code, security, access });
  // Security has two must fixes; accessibility and code one each, and accessibility has more in all.
  assert.deepEqual(m.groups.map((g) => g.kind), ["security", "access", "code"]);
  assert.deepEqual(m.groups[0].items.map((i) => i.title), ["Another key", "Key in the browser", "A note"]);
  assert.deepEqual(m.groups[1].items.map((i) => i.level), ["must", "should", "note"]);
  assert.deepEqual(m.groups[2].items.map((i) => [i.level, i.source]), [["must", "TypeScript"], ["should", "oxlint"]]);
  assert.deepEqual(m.counts, { must: 4, should: 2, note: 2 });
  assert.equal(m.total, 8);
  assert.equal(m.pending, false);
  assert.equal(countLine(m.counts), "4 must fix, 2 should fix, 2 notes");
});

test("a code problem keeps its first line as the title and the rest as detail", () => {
  const tsc = mergeChecks({ code }).groups.find((g) => g.kind === "code").items[0];
  assert.equal(tsc.title, "TS2322: Type 'string' is not assignable.");
  assert.equal(tsc.detail, "Details here.");
  assert.equal(tsc.where, "app/page.tsx:3:5");
});

test("a clean group sorts after one with problems; a failed or running one has no items", () => {
  const m = mergeChecks({ code: { ok: true, value: { ran: ["tsc"], skipped: [], problems: [] } }, access: { ok: false, error: "The preview has no page to audit yet." } });
  const by = Object.fromEntries(m.groups.map((g) => [g.kind, g]));
  assert.equal(by.security.pending, true);
  assert.equal(by.access.error, "The preview has no page to audit yet.");
  assert.equal(m.pending, true);
  assert.equal(m.total, 0);
  assert.equal(countLine(m.counts), null);
});

test("Fix it sends one item with what the agent needs, and the check to run again", () => {
  const m = mergeChecks({ code, security, access });
  const alt = m.groups.find((g) => g.kind === "access").items[0];
  const msg = fixItem(alt);
  assert.equal(msg.text, "Fix this accessibility issue.");
  assert.match(msg.files[0].text, /^\[critical\] image-alt on \/about: image-alt help \(1 element\) https:\/\/dequeuniversity\.com\/rules\/axe\/image-alt\n  main img: Element has no alt\n\nRun audit_page again/);
  const key = fixItem(m.groups[0].items[0]);
  assert.equal(key.text, "Fix this security issue.");
  assert.match(key.files[0].text, /Another key \(app\/a\.ts:1\)\nWhy it matters\.\nFix: Move it\.[\s\S]*security_check/);
});

test("the agent's text lists every group and caps the rows", () => {
  const text = formatChecks(mergeChecks({ code, security, access: { ok: false, error: "No page." } }), 2);
  assert.match(text, /^Check everything: 3 must fix, 1 should fix, 1 note\./);
  assert.match(text, /Security: 2 must fix, 1 note\.\n- \[must fix\] Another key/);
  assert.match(text, /…and 1 more \(run security_check/);
  assert.match(text, /Not checked: Supabase\./);
  assert.match(text, /Code: 1 must fix, 1 should fix\.\n…and 2 more \(run diagnostics/);
  assert.match(text, /Accessibility: didn't run \(No page\.\)\./);
});
