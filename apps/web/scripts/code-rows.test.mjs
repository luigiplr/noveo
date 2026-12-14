// The working scene's page for an edit (src/components/factory/codeRows.ts): the real lines around
// the change, what it removes and what it adds, numbered as in the file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { editRows } from "../src/components/factory/codeRows.ts";

const file = ["a", "b", "c", "d", "color: red;", "e", "f"].join("\n") + "\n";
const show = ({ rows, first }) => [first, rows.map((r) => `${" +-"[r.diff]}${r.text}`)];

test("an edit shows its lines in the file, before the write lands", () => {
  assert.deepEqual(show(editRows("color: red;", "color: blue;", file)), [2, [" b", " c", " d", "-color: red;", "+color: blue;", " e", " f"]]);
});

test("an edit read after the write still finds its place", () => {
  assert.deepEqual(show(editRows("color: red;", "color: blue;", file.replace("red", "blue"))), [2, [" b", " c", " d", "-color: red;", "+color: blue;", " e", " f"]]);
});

test("context carried in old_text stays plain, and a part of a line takes the whole line", () => {
  assert.deepEqual(show(editRows("d\ncolor: red", "d\ncolor: green;\nmargin: 0", file)), [2, [" b", " c", " d", "-color: red;", "+color: green;", "+margin: 0;", " e", " f"]]);
});

test("without the file, the change alone", () => {
  assert.deepEqual(show(editRows("x\ny", "x\nz", null)), [1, [" x", "-y", "+z"]]);
});
