// The built tool server (tools/design.js) as Noveo's sandbox runs it, in Node: a stub parent
// window and a noveo-host with the project's files in a Map. A shadcn theme is imported, tried on,
// applied to a starter-like project, and the project is audited.   npm run build && node --test test/server.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";

const target = new EventTarget();
globalThis.addEventListener = target.addEventListener.bind(target);
const fromServer = [];
const parent = { postMessage: (m) => fromServer.push(m) };
globalThis.parent = parent;

const files = new Map([
  ["app/globals.css", '@import "tailwindcss";\n\n@theme {\n  --color-brand: oklch(0.5 0.1 40);\n  --color-ink: oklch(0.2 0 0);\n  --color-paper: oklch(0.99 0 0);\n  --color-line: oklch(0.9 0 0);\n}\n'],
  ["app/layout.jsx", 'import "./globals.css";\nexport default function RootLayout({ children }) { return children; }\n'],
  ["app/page.jsx", 'export default function Page() { return <main className="bg-paper text-ink"><button className="bg-blue-600 text-white">Go</button></main>; }\n'],
  ["package.json", JSON.stringify({ dependencies: { "@fontsource-variable/inter-tight": "5.2.8" } })],
  ["DESIGN.md", "# Design\n\n## Colour\n\n- tokens\n"],
]);
const storage = {};
const settings = { notes: true, strict: false };
let previewCss = null;

const HOST = {
  read_file: ({ path }) => (files.has(path) ? { text: files.get(path) } : { error: `${path} doesn't exist.` }),
  write_file: ({ path, text }) => (files.set(path, text), { text: `Wrote ${path}.` }),
  list_files: () => ({ text: [...files.keys()].join("\n") }),
  storage_get: ({ key }) => ({ text: JSON.stringify(storage[key] ?? null) }),
  storage_set: ({ key, value }) => ((storage[key] = value), { text: "Saved." }),
  settings_get: () => ({ text: JSON.stringify(settings) }),
  preview_style: ({ css }) => ((previewCss = css), { text: "Set." }),
};

globalThis.noveoHost = {
  wasm: async () => { throw new Error("unused"); },
  file: async () => { throw new Error("unused"); },
  transport() {
    const t = { async start() {}, async close() {} };
    t.send = async (m) => {
      if (m.id === undefined) return;
      const reply = (result) => queueMicrotask(() => t.onmessage({ jsonrpc: "2.0", id: m.id, result }));
      if (m.method === "initialize") return reply({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "noveo-host", version: "1" } });
      if (m.method === "tools/list") return reply({ tools: Object.keys(HOST).map((name) => ({ name })) });
      if (m.method === "tools/call") {
        const r = HOST[m.params.name](m.params.arguments);
        return reply(r.error ? { isError: true, content: [{ type: "text", text: r.error }] } : { content: [{ type: "text", text: r.text }] });
      }
    };
    return t;
  },
};

await import("../tools/design.js");
let seq = 0;
async function call(name, args = {}) {
  const id = ++seq;
  target.dispatchEvent(Object.assign(new Event("message"), { source: parent, data: { jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } } }));
  for (let i = 0; i < 300; i++) {
    const r = fromServer.find((m) => m.id === id);
    if (r) return { error: !!r.result.isError, text: r.result.content[0].text, structured: r.result.structuredContent };
    await new Promise((res) => setTimeout(res, 5));
  }
  throw new Error(`${name}: no answer`);
}

const SHADCN = `:root { --background: oklch(1 0 0); --foreground: oklch(0.145 0 0); --primary: oklch(0.55 0.2 260); --border: oklch(0.92 0 0); --radius: 0.5rem; --font-sans: "Inter Tight", sans-serif; }
.dark { --background: oklch(0.145 0 0); --foreground: oklch(0.985 0 0); }`;

test("import, try on, apply", async () => {
  const imported = await call("design_import", { source: SHADCN, name: "Acme" });
  assert.equal(imported.error, false, imported.text);
  assert.match(imported.text, /Imported Acme: 4 colours/);
  assert.match((await call("design_systems")).text, /Acme/);

  const on = await call("design_try_on", { name: "Acme" });
  assert.match(on.text, /Mapped onto the project's brand, ink, paper, line/);
  assert.match(previewCss, /--color-brand: oklch\(0\.55 0\.2 260\)/);
  assert.equal(files.get("app/globals.css").includes("noveo-theme"), false, "trying on changes no file");

  const applied = await call("design_apply", { name: "Acme" });
  assert.equal(applied.error, false, applied.text);
  assert.match(files.get("app/globals.css"), /noveo-theme:start[\s\S]*--color-brand: oklch\(0\.55 0\.2 260\)[\s\S]*--font-sans: "Inter Tight Variable"/);
  assert.match(files.get("app/layout.jsx"), /import "@fontsource-variable\/inter-tight";/);
  assert.match(files.get("DESIGN.md"), /## Theme: Acme[\s\S]*## Colour/);
  assert.equal(previewCss, "", "applied: the try-on comes off");
  assert.equal((await call("design_try_on", { name: "Nope" })).error, true);
});

test("audit and the write hook", async () => {
  const audit = await call("design_audit");
  assert.match(audit.text, /app\/page\.jsx:1 bg-blue-600: use a token, like (brand|primary)/);
  const args = { path: "app/x.jsx", content: 'export const X = () => <p className="text-[#ff0000]">x</p>;' };
  const after = await call("design_check", { event: "tool:after", tool: "write_file", args, result: "Wrote app/x.jsx." });
  assert.match(after.structured.note, /text-\[#ff0000\]/);
  assert.deepEqual((await call("design_check", { event: "tool:before", tool: "write_file", args })).structured, {}, "not strict: nothing blocked");
  settings.strict = true;
  assert.match((await call("design_check", { event: "tool:before", tool: "write_file", args })).structured.block, /off the design system/);
  assert.deepEqual((await call("design_check", { event: "tool:after", tool: "write_file", args })).structured, {}, "strict blocks before, so no note after");
  assert.deepEqual((await call("design_check", { event: "tool:after", tool: "write_file", args: { path: "README.md", content: "#fff" } })).structured, {});
});
