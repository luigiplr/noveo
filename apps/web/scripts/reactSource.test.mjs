// The element picker finds where an element is written from React 19's stacks (src/ui/reactSource.ts),
// which come from the preview's iframe: a different Error, and in Vite's case maps with bare names.
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { reactSource } from "../src/ui/reactSource.ts";

const HOST = "http://localhost:5173";
/** A fiber whose stack was made in another realm, as the preview's are. */
function fiberAt(url) {
  const error = vm.runInNewContext(`new Error("react-stack-top-frame")`);
  assert.equal(error instanceof Error, false);
  error.stack = `Error: react-stack-top-frame
    at exports.jsxDEV (${HOST}/preview/node_modules/.vite/deps/react_jsx-dev-runtime.js?v=1:196:25)
    at App (${url}:1:1)
    at Object.react_stack_bottom_frame (${HOST}/preview/node_modules/.vite/deps/react-dom_client.js?v=1:14132:12)
    at renderWithHooks (${HOST}/preview/node_modules/.vite/deps/react-dom_client.js?v=1:14000:12)`;
  return { tag: 5, type: "h1", return: null, child: null, alternate: null, _debugStack: error };
}
/** A module whose first character maps to line 3 of its source. */
const serving = (source, asked = []) => async (url) => {
  asked.push(String(url));
  const map = { version: 3, sources: [source], names: [], mappings: "AAEA" };
  return new Response(`x\n//# sourceMappingURL=data:application/json;base64,${btoa(JSON.stringify(map))}\n`, { headers: { "content-type": "text/javascript" } });
};

test("a Vite app's element is found in its own folder, from the iframe's stack", async () => {
  const asked = [];
  const url = `${HOST}/preview/src/App.jsx?t=1`;
  const s = await reactSource(fiberAt(url), serving("App.jsx", asked));
  assert.equal(s.fileName, "src/App.jsx");
  assert.equal(s.lineNumber, 3);
  assert.deepEqual(asked, [url], "only the app's own module is read");
});

test("a source that names its place is left as it is", async () => {
  for (const source of ["turbopack:///[project]/app/page.jsx", "pod:/app/page.jsx", "/home/user/app/src/App.jsx"]) {
    assert.equal((await reactSource(fiberAt(`${HOST}/preview/_next/chunk.js`), serving(source))).fileName, source);
  }
});

test("a page that can't be read gives no source", async () => {
  assert.equal(await reactSource(fiberAt(`${HOST}/preview/src/App.jsx`), async () => { throw new Error("offline"); }), null);
});
