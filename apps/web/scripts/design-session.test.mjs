// A change made in the preview reaches the source even when it's made before the element's source
// was found (src/ui/design/session.ts): the page already shows the new text or classes by then.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stubs = new Map(Object.entries({
  "react": `export const useSyncExternalStore = () => null;`,
  "tailwindcss/theme.css?raw": `export default "";`,
  "@/linux": `
    export const APP_DIR = "/app";
    export const guestExec = async () => ({ code: 1, stdout: new Uint8Array() });
    export const readFile = async (f) => globalThis.__files[f] ?? null;
    export const writeFile = async (f, text) => { globalThis.__files[f] = text; };
  `,
  "@/ui/factory": `
    export const fileChanged = () => {};
    export const getState = () => ({ busy: false });
    export const onFactory = () => () => {};
    export const saveVersion = async () => {};
  `,
  "@/ui/selection": `export const askAgent = () => {};`,
  "./liveCss": `export const showClasses = async () => {};`,
}));
registerHooks({
  resolve(s, context, next) {
    if (stubs.has(s)) return { url: `noveo-test:${s}`, shortCircuit: true };
    if (s === "@/ui/quickEdit") return next(new URL("../src/ui/quickEdit.ts", import.meta.url).href, context);
    return next(/^\.\/(tailwind|labels)$/.test(s) ? `${s}.ts` : s, context);
  },
  load(url, context, next) {
    const s = url.slice("noveo-test:".length);
    if (stubs.has(s)) return { format: "module", source: stubs.get(s), shortCircuit: true };
    return next(url, context);
  },
});
globalThis.window = globalThis;
globalThis.Node = { TEXT_NODE: 3, ELEMENT_NODE: 1 };
const design = await import("../src/ui/design/session.ts");

const SOURCE = `export default function App() {
  return (
    <main>
      <h1 className="text-4xl font-bold">
        Get your hands in the clay.
      </h1>
    </main>
  );
}
`;

/** The h1 as the page has it, with what the panel reads of an element. */
function heading() {
  const node = { nodeType: 3, data: "Get your hands in the clay." };
  const attrs = { class: "text-4xl font-bold" };
  const style = new Proxy({}, { get: (_, k) => (k === "getPropertyValue" ? () => "" : "") });
  const doc = { defaultView: { getComputedStyle: () => style } };
  return {
    tagName: "H1", childNodes: [node], firstChild: node, children: [], childElementCount: 0, parentElement: null, isConnected: true, id: "",
    ownerDocument: doc, getAttribute: (k) => attrs[k] ?? null, setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute: (k) => { delete attrs[k]; },
    getBoundingClientRect: () => ({ width: 1, height: 1 }),
  };
}

/** Picks the heading, makes the change at once, and only then lets its source be found. */
async function changeBeforeFound(change) {
  globalThis.__files = { "src/App.jsx": SOURCE };
  let found;
  const sources = new Promise((r) => { found = r; });
  design.select({ el: heading(), sources, files: Promise.resolve([]), labelOf: () => "h1", pick: () => {} });
  change();
  found([{ file: "src/App.jsx", line: 4, col: 7, name: "h1", host: true }]);
  await new Promise((r) => setTimeout(r, 700)); // past the pause before a write
  return globalThis.__files["src/App.jsx"];
}

test("text typed before the source is found is written to it", async () => {
  const code = await changeBeforeFound(() => design.setElementText("Make your first mug."));
  assert.equal(code, SOURCE.replace("Get your hands in the clay.", "Make your first mug."));
});

test("a class changed before the source is found is written to it", async () => {
  const code = await changeBeforeFound(() => design.setProp("fontSize", null));
  assert.match(code, /<h1 className="font-bold">/);
});
