// Visual edit's in-place text edit: when the new text can go straight into the source.   node --test scripts/quickEdit.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { planTextEdit } from "../src/ui/quickEdit.ts";

const page = { path: "app/page.jsx", text: "export default function Page() {\n  return <h1 className=\"x\">Hello there</h1>;\n}\n" };

test("text that appears once is replaced in its file", () => {
  assert.deepEqual(planTextEdit([page], "Hello there", "  Hi   you "), { path: "app/page.jsx", text: page.text.replace("Hello there", "Hi you") });
});

test("text found in an outer component's file is edited there", () => {
  const button = { path: "app/Button.jsx", text: "export const Button = ({ children }) => <button>{children}</button>;\n" };
  const home = { path: "app/page.jsx", text: "<Button>Save changes</Button>" };
  assert.equal(planTextEdit([button, home, home], "Save changes", "Save")?.path, "app/page.jsx");
});

test("ambiguous, missing, unchanged or JSX-breaking edits go to the agent", () => {
  assert.equal(planTextEdit([{ path: "a.jsx", text: "<p>Go</p><p>Go</p>" }], "Go", "Run"), null);
  assert.equal(planTextEdit([page, { path: "b.jsx", text: "Hello there" }], "Hello there", "Hi"), null);
  assert.equal(planTextEdit([page], "Goodbye", "Hi"), null);
  assert.equal(planTextEdit([page], "Hello there", "Hello there "), null);
  assert.equal(planTextEdit([page], "Hello there", "Hi {name}"), null);
  assert.equal(planTextEdit([page], "Hello there", "a <b>"), null);
  assert.equal(planTextEdit([page], "Hello there", ""), null);
  // Part of a longer word is not the element's text.
  assert.equal(planTextEdit([{ path: "a.jsx", text: "<p>Saved</p>" }], "Save", "Keep"), null);
});
