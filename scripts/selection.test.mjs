// Visual edit's pick, as the model reads it.   node --test scripts/selection.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { appPath, describePick, lastPick, pickLabel, setPick, takePick } from "../src/ui/selection.ts";

test("bundler file names become app paths", () => {
  assert.equal(appPath("turbopack:///[project]/app/page.jsx"), "app/page.jsx");
  assert.equal(appPath("pod:/app/components/Hero.jsx"), "app/components/Hero.jsx");
  assert.equal(appPath("file:///home/user/app/app/layout.jsx?x=1"), "app/layout.jsx");
  assert.equal(appPath("../app/page.tsx"), "app/page.tsx");
});

test("a pick goes out once, and get_selection keeps it", () => {
  const p = { file: "app/page.jsx", line: 12, col: 5, component: "Hero", owners: ["Hero", "Page"], tag: 'button.rounded "Save"', path: "main > section > button", text: "Save", html: "<button>Save</button>", route: "/" };
  setPick(p);
  assert.equal(pickLabel(p), "Hero · app/page.jsx:12");
  assert.match(describePick(p), /Source: app\/page\.jsx:12:5\nComponent: Hero \(inside Page\)/);
  assert.equal(takePick(), p);
  assert.equal(takePick(), null);
  assert.equal(lastPick(), p);
  assert.match(describePick({ ...p, file: undefined }), /Source: unknown/);
});
