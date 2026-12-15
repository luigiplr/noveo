// Sculta as a Noveo extension: an MCP server that runs Sculta's WebAssembly engine in the
// extension's sandboxed frame, so models build, render and export at the browser's own speed
// with nothing installed. The same four tools as Sculta's own MCP server (eval, inspect, tx,
// export); outputs are written into the open project through noveo-host's write_file.
//
// Noveo's agent talks to this server over the frame's postMessage channel (plain JSON-RPC from
// the parent); CLIs in Linux reach it the same way through `noveo-mcp sculta`. The server is a
// few handlers written out, as Sculta's own is, so the bundle is the engine's glue and this.
import { loadSculta } from "sculta-3d/edge";

const VIEWS = ["quad", "front", "back", "right", "left", "top", "iso"];
const TOPICS = ["deform", "curves", "uv", "normals", "remesh", "scene"];
const FORMATS = new Set(["glb", "step", "stp", "3mf", "stl", "obj", "svg", "png"]);
const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

// Compile and instantiate the engine as soon as the bundle loads, so the first call is warm.
const engine = globalThis.noveoHost.wasm("sculta.wasm").then((mod) => loadSculta(mod));
let session = null;
const sessionOf = async () => (session ??= (await engine).createSession());

// --- noveo-host: Noveo's side, for writing files --------------------------------------------

const host = (() => {
  const t = globalThis.noveoHost.transport();
  const waiting = new Map();
  let seq = 0;
  let ready = null;
  t.onmessage = (m) => {
    if (m.id === undefined || !waiting.has(m.id)) return;
    const w = waiting.get(m.id);
    waiting.delete(m.id);
    m.error ? w.reject(new Error(m.error.message)) : w.resolve(m.result);
  };
  const request = (method, params) => new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, { resolve, reject });
    t.send({ jsonrpc: "2.0", id, method, params });
  });
  const connect = () => (ready ??= (async () => {
    await t.start();
    const r = await request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "sculta", version: "1" } });
    await t.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    const { tools } = await request("tools/list", {});
    return new Set(tools.map((x) => x.name));
  })());
  return {
    async write(path, data) {
      const tools = await connect();
      if (!tools.has("write_file")) throw new Error("Sculta may not write files in this project. Allow \"Change your project's files\" for it in Settings → Packages.");
      const binary = typeof data !== "string";
      const r = await request("tools/call", { name: "write_file", arguments: { path, text: binary ? toBase64(data) : data, encoding: binary ? "base64" : "utf8" } });
      if (r.isError) throw new Error(r.content?.[0]?.text ?? `couldn't write ${path}`);
    },
  };
})();

function toBase64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// --- the tools ------------------------------------------------------------------------------

async function toolList() {
  const spec = (await engine).spec({ dialect: "pipe", gbnf: false });
  const outOpts = {
    part: { type: "string", description: "Named part (default: the last one)." },
    scene: { type: "boolean", description: "All parts." },
    size: { type: "integer", description: "PNG size in px (default 512)." },
    view: { type: "string", enum: VIEWS },
  };
  return [
    {
      name: "eval",
      description: `Run Sculta-Pipe in this session (strict=true by default rolls back a non-manifold result; lints). out[] writes files into the project in the same call (.glb .step .3mf .stl .obj .svg .png); a .png also comes back as an image. Smooth or organic shapes (a car body, a bottle): loft between profiles, revolve, subsurf to round a blocky mesh, bevel for rounded edges; inspect topic=curves has bezier, nurbs and sweep, topic=deform has taper-like deforms. Render a .png to look before exporting.\n${spec}`,
      inputSchema: { type: "object", properties: { code: { type: "string" }, strict: { type: "boolean" }, out: { type: "array", items: { type: "string" }, description: "Project paths to export or render." }, ...outOpts }, required: ["code"] },
    },
    {
      name: "inspect",
      description: "Scene invariants, one part's features, the full lint and contacts, or a topic's spec. Changes nothing.",
      inputSchema: { type: "object", properties: { topic: { type: "string", enum: TOPICS }, part: { type: "string" }, lint: { type: "boolean" } } },
    },
    {
      name: "tx",
      description: "Copy-on-write snapshots: checkpoint, rollback, undo or reset.",
      inputSchema: { type: "object", properties: { action: { type: "string", enum: ["checkpoint", "rollback", "undo", "reset"] }, tag: { type: "string" } }, required: ["action"] },
      annotations: { destructiveHint: true },
    },
    {
      name: "export",
      description: "Write the model into the project as .glb, .step, .3mf, .stl, .obj, .svg or .png (a .png also comes back as an image).",
      inputSchema: { type: "object", properties: { path: { type: "string" }, paths: { type: "array", items: { type: "string" } }, ...outOpts } },
    },
  ];
}

function pathsOf(args, ...keys) {
  const out = [];
  for (const k of keys) {
    const v = args[k];
    if (v === undefined || v === null) continue;
    for (const p of Array.isArray(v) ? v : [v]) {
      if (typeof p !== "string" || !p.trim()) throw new Error(`every entry in '${k}' must be a non-empty path`);
      if (!out.includes(p.trim())) out.push(p.trim());
    }
  }
  return out;
}

function exportOptions(args) {
  const part = typeof args.part === "string" && args.part.trim() ? args.part.trim() : undefined;
  const scene = args.scene === true;
  if (part && scene) throw new Error("pass either 'part' or scene=true, not both");
  const size = Number.isInteger(args.size) ? args.size : 512;
  if (size < 16 || size > 4096) throw new Error("'size' must be between 16 and 4096");
  const view = typeof args.view === "string" ? args.view.trim().toLowerCase() : "quad";
  if (!VIEWS.includes(view)) throw new Error(`'view' must be one of ${VIEWS.join(", ")}`);
  return { part, scene, size, view };
}

/** Writes one output; returns its line and, for a PNG, its bytes. */
async function exportOne(s, path, { part, scene, size, view }) {
  const ext = path.split(".").at(-1).toLowerCase();
  if (!FORMATS.has(ext)) throw new Error(`Sculta can't write .${ext} here (use ${[...FORMATS].join(", ")})`);
  const t0 = performance.now();
  if (ext === "png") {
    const bytes = s.exportViewPngBytes({ part, size, view, scene });
    await host.write(path, bytes);
    return [`OK rendered ${view} preview '${path}'${scene ? " (scene)" : ""} [${(performance.now() - t0).toFixed(1)}ms]`, bytes];
  }
  if (ext === "svg") {
    const svg = scene ? s.exportSceneSvg() : new TextDecoder().decode(s.exportBytes("svg", { part }));
    await host.write(path, svg);
    return [`OK drew engineering blueprint '${path}' [${(performance.now() - t0).toFixed(1)}ms]`, null];
  }
  const bytes = scene ? s.exportSceneBytes(ext) : s.exportBytes(ext, { part, size });
  await host.write(path, bytes);
  return [`OK exported '${path}' (${bytes.length} bytes${scene ? ", scene" : ""}) [${(performance.now() - t0).toFixed(1)}ms]`, null];
}

function notes(s, { part, scene }) {
  const sync = s.syncStatus();
  const out = [];
  if (!scene && !part && Number(sync.parts ?? 0) > 1) out.push(`NOTE: exported last part '${sync.last_part || "last"}' only (parts=${sync.parts}); pass scene=true for all parts`);
  if (scene && Array.isArray(sync.consumed_helpers) && sync.consumed_helpers.length) out.push(`note: scene includes ${sync.consumed_helpers.length} consumed helper(s) [${sync.consumed_helpers.join(", ")}]; prefix with '_' or del() to omit`);
  return out;
}

async function exportAll(s, paths, opts, lines) {
  const pngs = [];
  for (const p of paths) {
    const [line, png] = await exportOne(s, p, opts);
    lines.push(line);
    if (png) pngs.push(png);
  }
  lines.push(...notes(s, opts));
  return pngs;
}

async function callTool(name, args = {}) {
  const s = await sessionOf();
  if (name === "eval") {
    if (typeof args.code !== "string") throw new Error("missing 'code'");
    const paths = pathsOf(args, "out");
    const opts = exportOptions(args);
    const obs = s.eval(args.code, { strict: args.strict ?? true });
    const lines = [obs.text];
    const critique = s.lint().critique;
    if (critique) lines.push(critique);
    if (!obs.ok || !paths.length) return { lines, pngs: [], error: !obs.ok };
    return { lines, pngs: await exportAll(s, paths, opts, lines) };
  }
  if (name === "inspect") {
    if (args.topic) return { lines: [(await engine).specTopic(args.topic)] };
    if (args.lint) return { lines: [s.lint().text] };
    if (args.part) return { lines: [s.inspectPart(args.part), s.features(args.part).text] };
    return { lines: [s.inspect().text] };
  }
  if (name === "tx") return { lines: [s.tx(args.action ?? "", args.tag ?? "")] };
  if (name === "export") {
    const paths = pathsOf(args, "path", "paths");
    if (!paths.length) throw new Error("name a 'path' or 'paths'");
    const lines = [];
    return { lines, pngs: await exportAll(s, paths, exportOptions(args), lines) };
  }
  throw new Error(`unknown tool '${name}' (eval, inspect, tx, export)`);
}

// --- MCP over the frame's channel -----------------------------------------------------------

const send = (m) => parent.postMessage(m, "*");

async function answer(m) {
  switch (m.method) {
    case "initialize":
      return {
        protocolVersion: PROTOCOLS.includes(m.params?.protocolVersion) ? m.params.protocolVersion : PROTOCOLS[0],
        capabilities: { tools: {} },
        serverInfo: { name: "sculta", title: "Sculta", version: "1" },
        instructions: "Sculta models watertight 3D parts from Sculta-Pipe code. Build with eval (out=[...] writes .glb/.step/.png files into the project in the same call), check with inspect, and export with export. The language is in eval's description; inspect with a topic (curves, deform, uv, normals, remesh, scene) gives the rest, so read the one you need before trying syntax. For smooth shapes use loft, revolve, subsurf and bevel, or the curves topic, not stacked boxes.",
      };
    case "ping":
      return {};
    case "tools/list":
      return { tools: await toolList() };
    case "tools/call": {
      try {
        const r = await callTool(m.params?.name, m.params?.arguments ?? {});
        return {
          content: [{ type: "text", text: r.lines.join("\n") }, ...(r.pngs ?? []).map((b) => ({ type: "image", data: toBase64(b), mimeType: "image/png" }))],
          ...(r.error ? { isError: true } : {}),
        };
      } catch (e) {
        return { isError: true, content: [{ type: "text", text: `ERR: ${e instanceof Error ? e.message : String(e)}` }] };
      }
    }
    default:
      throw Object.assign(new Error(`method not found: ${m.method}`), { code: -32601 });
  }
}

addEventListener("message", (e) => {
  const m = e.source === parent ? e.data : null;
  // Only plain JSON-RPC: noveo-host's messages come wrapped, and file answers aren't JSON-RPC.
  if (!m || m.jsonrpc !== "2.0" || typeof m.method !== "string") return;
  if (m.id === undefined) return; // notifications: nothing to do
  answer(m).then(
    (result) => send({ jsonrpc: "2.0", id: m.id, result }),
    (err) => send({ jsonrpc: "2.0", id: m.id, error: { code: err.code ?? -32603, message: err.message } }),
  );
});
