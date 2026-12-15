// Design systems, as a Noveo plugin: bring any design system into a project, try it on in the
// preview, apply it, and keep the agent on it. An MCP server in the plugin sandbox; Noveo's side
// (noveo-host) reads and writes the project's files, keeps the imported systems per project, reads
// this plugin's settings and styles the preview.
//
// Tools: design_import, design_systems, design_try_on, design_apply, design_audit, and
// design_check, which the manifest hooks to the agent's write_file and edit_file.
import { auditText, checks, report } from "./audit.mjs";
import { applyToCss, applyToDesign, applyToLayout, fontsToInstall, mapToProject, projectTokens, tryOnCss } from "./project.mjs";
import { importSystem, summary, tokenName } from "./system.mjs";

const CSS_PATHS = ["app/globals.css", "src/app/globals.css", "src/styles/globals.css", "styles/globals.css", "src/index.css", "src/app.css"];
const LAYOUTS = ["app/layout.tsx", "app/layout.jsx", "app/layout.js", "src/app/layout.tsx", "src/app/layout.jsx", "src/app/layout.js"];

// --- noveo-host ---------------------------------------------------------------------------------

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
    await request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "noveo-design", version: "1" } });
    await t.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    return new Set((await request("tools/list", {})).tools.map((x) => x.name));
  })());
  /** Calls a noveo-host tool; its text, or throws with its error. */
  const call = async (name, args = {}) => {
    const tools = await connect();
    if (!tools.has(name)) throw new Error(`Design systems isn't allowed to ${name.replace(/_/g, " ")} here. Check its permissions in Settings → Plugins.`);
    const r = await request("tools/call", { name, arguments: args });
    const text = r.content?.find((c) => c.type === "text")?.text ?? "";
    if (r.isError) throw new Error(text || `${name} didn't work`);
    return text;
  };
  return {
    call,
    can: async (name) => (await connect()).has(name),
    read: async (path) => { try { return await call("read_file", { path }); } catch { return null; } },
    write: (path, text) => call("write_file", { path, text }),
    get: async (key) => JSON.parse(await call("storage_get", { key, scope: "project" })),
    set: (key, value) => call("storage_set", { key, value, scope: "project" }),
    settings: async () => { try { return JSON.parse(await call("settings_get")); } catch { return {}; } },
  };
})();

async function firstOf(paths) {
  for (const p of paths) {
    const text = await host.read(p);
    if (text !== null) return { path: p, text };
  }
  return null;
}

const systems = async () => (await host.get("systems").catch(() => null)) ?? {};

async function findSystem(name) {
  const all = await systems();
  const key = tokenName(name ?? "") ?? "";
  const sys = all[key] ?? Object.values(all).find((s) => s.name.toLowerCase() === String(name ?? "").toLowerCase());
  if (!sys) throw new Error(Object.keys(all).length ? `No system called ${name}. There's ${Object.values(all).map((s) => s.name).join(", ")}.` : "Import a design system first, with design_import.");
  return sys;
}

// --- tools ---------------------------------------------------------------------------------------

const TOOLS = [
  {
    name: "design_import",
    description: "Imports a design system into this project's list: a shadcn or tweakcn theme's CSS (the :root and .dark variables), a Tailwind 4 @theme block, any stylesheet's custom properties, or design tokens JSON (W3C or Tokens Studio). For a website, fetch its CSS with web_fetch first and pass that. Nothing in the project changes until design_apply.",
    inputSchema: { type: "object", properties: { source: { type: "string", description: "The CSS or JSON, as text." }, name: { type: "string" } }, required: ["source"] },
  },
  {
    name: "design_systems",
    description: "Lists the systems imported into this project, and the tokens the project uses now (from its globals.css).",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: "design_try_on",
    description: "Shows an imported system in the preview, mapped onto the project's own token names, without changing any file. name: \"\" takes it off.",
    inputSchema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
  },
  {
    name: "design_apply",
    description: "Writes an imported system into the project: its tokens in globals.css (replacing an earlier theme block), font imports in the layout, and a Theme section in DESIGN.md. Ask the person before applying.",
    inputSchema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
    annotations: { destructiveHint: true },
  },
  {
    name: "design_audit",
    description: "Checks the project's files for what isn't on its design system: hard-coded colours, Tailwind palette classes, arbitrary sizes and inline fonts, each with the token to use instead.",
    inputSchema: { type: "object", properties: { paths: { type: "array", items: { type: "string" }, description: "Only these files (default: all of them)." } } },
    annotations: { readOnlyHint: true },
  },
  {
    name: "design_check",
    description: "Noveo calls this on the agent's file writes (a hook). It isn't for the agent to call.",
    inputSchema: { type: "object", properties: { event: { type: "string" }, tool: { type: "string" }, args: { type: "object" }, result: { type: "string" } }, required: ["event"] },
  },
];

async function tokensNow() {
  const css = await firstOf(CSS_PATHS);
  return { css, tokens: projectTokens(css?.text ?? "") };
}

async function callTool(name, args) {
  if (name === "design_import") {
    const sys = importSystem(args.source, typeof args.name === "string" && args.name.trim() ? args.name.trim() : undefined);
    const key = tokenName(sys.name) ?? "imported";
    const all = await systems();
    all[key] = sys;
    await host.set("systems", all);
    return [`Imported ${summary(sys)}.`, ...sys.warnings, `Try it on with design_try_on { "name": "${sys.name}" }, then apply it with design_apply once the person agrees.`].join("\n");
  }
  if (name === "design_systems") {
    const all = Object.values(await systems());
    const { css, tokens } = await tokensNow();
    const now = Object.keys(tokens.colors).length ? `The project's colour tokens (${css.path}): ${Object.entries(tokens.colors).map(([k, v]) => `${k} ${v}`).join(", ")}.` : "The project has no colour tokens yet.";
    return [all.length ? `Imported: ${all.map(summary).join("\n")}` : "Nothing imported yet.", now].join("\n");
  }
  if (name === "design_try_on") {
    if (!String(args.name ?? "").trim()) {
      await host.call("preview_style", { css: "" });
      return "Took it off the preview.";
    }
    const sys = await findSystem(args.name);
    const { tokens } = await tokensNow();
    await host.call("preview_style", { css: tryOnCss(mapToProject(sys, tokens)) });
    const mapped = Object.keys(tokens.colors).filter((k) => !(k in sys.colors));
    return `${sys.name} is on the preview.${mapped.length ? ` Mapped onto the project's ${mapped.join(", ")}.` : ""} The project's files haven't changed.`;
  }
  if (name === "design_apply") {
    const sys = await findSystem(args.name);
    const { css, tokens } = await tokensNow();
    if (!css) throw new Error("This project has no globals.css (app/globals.css) to put the tokens in.");
    const mapped = mapToProject(sys, tokens);
    const pkg = await host.read("package.json");
    let deps = {};
    try { const j = JSON.parse(pkg ?? "{}"); deps = { ...j.dependencies, ...j.devDependencies }; } catch { /* no package.json */ }
    const installed = new Set(Object.keys(deps));
    const install = fontsToInstall(mapped, installed);
    const notes = install.map((f) => `${f} isn't installed: add its @fontsource package and import it in the layout.`);
    const changed = [];
    const write = async (path, before, after) => { if (after !== before) { await host.write(path, after); changed.push(path); } };
    await write(css.path, css.text, applyToCss(css.text, mapped));
    const layout = await firstOf(LAYOUTS);
    if (layout) await write(layout.path, layout.text, applyToLayout(layout.text, mapped, installed));
    const md = await host.read("DESIGN.md");
    await write("DESIGN.md", md, applyToDesign(md ?? "", mapped, notes));
    // Applied: what was only tried on is now the project's own.
    await host.call("preview_style", { css: "" }).catch(() => {});
    return [`Applied ${sys.name}: ${changed.join(", ") || "nothing changed"}.`, ...notes].join("\n");
  }
  if (name === "design_audit") {
    const { tokens } = await tokensNow();
    const paths = Array.isArray(args.paths) && args.paths.length ? args.paths : (await host.call("list_files")).split("\n").filter(checks);
    const findings = [];
    for (const path of paths.slice(0, 400)) {
      const text = await host.read(path);
      if (text !== null) for (const f of auditText(text, path, tokens.colors)) findings.push({ ...f, path });
    }
    if (!findings.length) return `On system: ${paths.length} files checked.`;
    return `${findings.length} things off the design system in ${new Set(findings.map((f) => f.path)).size} files:\n${report(findings)}`;
  }
  if (name === "design_check") {
    const a = args.args ?? {};
    const path = typeof a.path === "string" ? a.path : "";
    const text = typeof a.content === "string" ? a.content : typeof a.new_text === "string" ? a.new_text : "";
    if (!path || !text || !checks(path)) return {};
    const { tokens } = await tokensNow();
    const findings = auditText(text, path, tokens.colors);
    if (!findings.length) return {};
    const s = await host.settings();
    const said = `${path} is off the design system:\n${report(findings, 12)}`;
    if (args.event === "tool:before") return s.strict ? { block: `${said}\nUse the project's tokens (DESIGN.md).` } : {};
    if (args.event === "tool:after" && s.notes !== false && !s.strict) return { note: `${said}\nSwitch these to the tokens.` };
    return {};
  }
  throw new Error(`No tool called ${name}.`);
}

// --- MCP over the frame's channel -----------------------------------------------------------------

const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

async function answer(m) {
  switch (m.method) {
    case "initialize":
      return {
        protocolVersion: PROTOCOLS.includes(m.params?.protocolVersion) ? m.params.protocolVersion : PROTOCOLS[0],
        capabilities: { tools: {} },
        serverInfo: { name: "design", title: "Design systems", version: "1" },
        instructions: "Bring a design system into the project (design_import), show it in the preview (design_try_on), apply it once the person agrees (design_apply), and check the project against it (design_audit).",
      };
    case "ping":
      return {};
    case "tools/list":
      return { tools: TOOLS };
    case "tools/call":
      try {
        const r = await callTool(m.params?.name, m.params?.arguments ?? {});
        // Hooks get structured answers; the agent gets text.
        if (typeof r === "object") return { content: [{ type: "text", text: JSON.stringify(r) }], structuredContent: r };
        return { content: [{ type: "text", text: r }] };
      } catch (e) {
        return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
      }
    default:
      throw Object.assign(new Error(`method not found: ${m.method}`), { code: -32601 });
  }
}

addEventListener("message", (e) => {
  const m = e.source === parent ? e.data : null;
  if (!m || m.jsonrpc !== "2.0" || typeof m.method !== "string" || m.id === undefined) return;
  answer(m).then(
    (result) => parent.postMessage({ jsonrpc: "2.0", id: m.id, result }, "*"),
    (err) => parent.postMessage({ jsonrpc: "2.0", id: m.id, error: { code: err.code ?? -32603, message: err.message } }, "*"),
  );
});
