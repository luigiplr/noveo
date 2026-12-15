// noveo-host: the MCP server a plugin's tools call back into Noveo through. It offers only the
// tools its grant allows: files:read, files:write, guest:exec, net (only the hosts granted,
// through the tab's own fetch with the extension/Relay fallback), storage (a small record of its
// own, per browser or per project), preview:read and preview:style. settings_get, the plugin's
// own settings, needs no permission. secrets:request and model aren't tools here: a plugin asks
// the person for a key with MCP elicitation, and the model with MCP sampling, on its own server's
// connection (./host.ts). It never reads saved secrets.
//
// What it touches is passed in (HostDeps), so the permission rules run under `node --test`.
import { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import { hostAllowed, type Grant } from "./manifest";

const HOST_SERVER = "noveo-host";

/** A screenshot, base64. */
type Shot = { label: string; data: string; mimeType: string };

export type HostDeps = {
  listFiles(): Promise<string[]>;
  readFile(path: string): Promise<string | null>;
  /** A file's bytes, for binary files (read_file with encoding "base64"). */
  readBytes(path: string): Promise<Uint8Array | null>;
  writeFile(path: string, content: string | Uint8Array): Promise<void>;
  deleteFile(path: string): Promise<void>;
  exec(command: string, timeoutMs: number, signal?: AbortSignal): Promise<{ code: number; output: string }>;
  fetch: typeof fetch;
  /** The plugin's own record: one for this browser, and one per project ("project"). */
  storage: { get(scope?: "project"): Promise<Record<string, unknown>>; set(value: Record<string, unknown>, scope?: "project"): Promise<void> };
  /** What the person set in the plugin's settings form, over the manifest's defaults. */
  settings(): Promise<Record<string, unknown>>;
  /** The preview (preview:read, preview:style): its page as text and elements, screenshots, and the plugin's own CSS in it. */
  preview: {
    snapshot(opts: { screenshot: boolean; query?: string }): Promise<{ route: string; text: string; image?: { data: string; mimeType: string } }>;
    screenshots(widths: number[]): Promise<Shot[]>;
    setStyle(css: string): Promise<void>;
  };
};

/** Paths an extension may not read or write: the project's secrets, and anything outside it. */
export function refusedPath(path: string): string | null {
  const p = path.trim().replace(/^\.\//, "");
  if (!p || p.startsWith("/") || p.split("/").includes("..")) return "Use a path inside the project.";
  if (/(^|\/)\.env(\.|$)/.test(p) || /(^|\/)\.git(\/|$)/.test(p)) return `${p} is off limits to plugins.`;
  return null;
}

const MAX_FETCH = 2 * 2 ** 20;
/** A written file's text: 4 MB of UTF-8, or base64 for 24 MB of bytes. */
const MAX_WRITE = 32 * 2 ** 20;
const MAX_TEXT = 4 * 2 ** 20;

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** base64 to bytes, or null when it isn't base64. */
function fromBase64(b64: string): Uint8Array | null {
  const clean = b64.replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 === 1) return null;
  try { return Uint8Array.from(atob(clean), (c) => c.charCodeAt(0)); } catch { return null; }
}
const MAX_STORAGE = 2 ** 20;

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const fail = (t: string) => ({ isError: true, content: [{ type: "text" as const, text: t }] });

/** A noveo-host server for one extension, with the tools `grant` allows. */
export function createHostServer(ext: string, grant: Grant, deps: HostDeps): McpServer {
  const server = new McpServer({ name: HOST_SERVER, title: "Noveo", version: "1.0.0" }, {
    instructions: `Noveo's side of ${ext}: the tools here are the ones the person allowed.`,
  });
  const can = (p: Grant["permissions"][number]) => grant.permissions.includes(p);

  if (can("files:read")) {
    server.registerTool("list_files", { description: "Lists the open project's files.", inputSchema: z.object({}), annotations: { readOnlyHint: true } },
      async () => text((await deps.listFiles()).filter((p) => !refusedPath(p)).join("\n")));
    server.registerTool("read_file", {
      description: "Reads a file of the open project. Binary files (an image, a model) come as base64 with encoding \"base64\".",
      inputSchema: z.object({ path: z.string(), encoding: z.enum(["utf8", "base64"]).default("utf8") }),
      annotations: { readOnlyHint: true },
    }, async ({ path, encoding }) => {
      const no = refusedPath(path);
      if (no) return fail(no);
      if (encoding === "base64") {
        const b = await deps.readBytes(path);
        if (b === null) return fail(`${path} doesn't exist.`);
        if (b.length > MAX_WRITE * 3 / 4) return fail(`${path} is too big to read here (24 MB at most).`);
        return text(toBase64(b));
      }
      const t = await deps.readFile(path);
      return t === null ? fail(`${path} doesn't exist.`) : text(t);
    });
  }

  if (can("files:write")) {
    server.registerTool("write_file", {
      description: "Writes a file of the open project, replacing it. Binary files (a model, an image) go as base64 with encoding \"base64\".",
      inputSchema: z.object({ path: z.string(), text: z.string().max(MAX_WRITE), encoding: z.enum(["utf8", "base64"]).default("utf8") }),
    }, async ({ path, text: body, encoding }) => {
      const no = refusedPath(path);
      if (no) return fail(no);
      if (encoding === "base64") {
        const bytes = fromBase64(body);
        if (!bytes) return fail("That isn't valid base64.");
        await deps.writeFile(path, bytes);
      } else {
        if (body.length > MAX_TEXT) return fail("That's more text than one file may hold here (4 MB).");
        await deps.writeFile(path, body);
      }
      return text(`Wrote ${path}.`);
    });
    server.registerTool("delete_file", { description: "Deletes a file of the open project.", inputSchema: z.object({ path: z.string() }), annotations: { destructiveHint: true } },
      async ({ path }) => {
        const no = refusedPath(path);
        if (no) return fail(no);
        await deps.deleteFile(path);
        return text(`Deleted ${path}.`);
      });
  }

  if (can("guest:exec")) {
    server.registerTool("exec", {
      description: "Runs a shell command in the tab's Linux, in the project folder. Returns the exit code and output.",
      inputSchema: z.object({ command: z.string().min(1).max(8000), timeout_ms: z.number().int().min(1000).max(600_000).optional() }),
    }, async ({ command, timeout_ms }, ctx) => {
      const r = await deps.exec(command, timeout_ms ?? 120_000, ctx.mcpReq.signal);
      return text(`exit ${r.code}\n${r.output.slice(-100_000)}`);
    });
  }

  if (can("net") && grant.net.length) {
    server.registerTool("fetch", {
      description: `Sends an HTTPS request to one of the hosts ${ext} may reach (${grant.net.join(", ")}), from this browser. No cookies are sent.`,
      inputSchema: z.object({
        url: z.url({ protocol: /^https$/ }),
        method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"]).default("GET"),
        headers: z.record(z.string(), z.string()).default({}),
        body: z.string().max(MAX_FETCH).optional(),
      }),
    }, async ({ url, method, headers, body }, ctx) => {
      const u = new URL(url);
      if (!hostAllowed(u.hostname, grant.net)) return fail(`${u.hostname} isn't one of the hosts ${ext} may reach.`);
      const res = await deps.fetch(u.href, { method, headers, body, credentials: "omit", redirect: "follow", signal: ctx.mcpReq.signal });
      // A redirect to a host it may not reach is refused after the fact: its body isn't passed on.
      const final = new URL(res.url || u.href);
      if (!hostAllowed(final.hostname, grant.net)) return fail(`${u.hostname} redirected to ${final.hostname}, which ${ext} may not reach.`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      const out = bytes.length > MAX_FETCH ? bytes.subarray(0, MAX_FETCH) : bytes;
      return text(JSON.stringify({ status: res.status, headers: Object.fromEntries(res.headers), body: new TextDecoder().decode(out), truncated: bytes.length > MAX_FETCH }));
    });
  }

  if (can("storage")) {
    const scope = z.enum(["browser", "project"]).default("browser").describe("browser: one record for this browser; project: one per project.");
    const where = (sc: "browser" | "project") => (sc === "project" ? "project" as const : undefined);
    server.registerTool("storage_get", { description: "Reads a value this plugin saved (all of them without a key).", inputSchema: z.object({ key: z.string().max(200).optional(), scope }), annotations: { readOnlyHint: true } },
      async ({ key, scope: sc }) => {
        const all = await deps.storage.get(where(sc));
        return text(JSON.stringify(key === undefined ? all : all[key] ?? null));
      });
    server.registerTool("storage_set", { description: "Saves a JSON value under a key (null removes it). Up to 1 MB in each scope.", inputSchema: z.object({ key: z.string().min(1).max(200), value: z.json(), scope }) },
      async ({ key, value, scope: sc }) => {
        const all = { ...(await deps.storage.get(where(sc))) };
        if (value === null) delete all[key]; else all[key] = value;
        if (JSON.stringify(all).length > MAX_STORAGE) return fail("That's more than this plugin may keep (1 MB).");
        await deps.storage.set(all, where(sc));
        return text("Saved.");
      });
  }

  // A plugin's own settings need no permission: they're what the person typed into its form.
  server.registerTool("settings_get", { description: "Reads this plugin's settings: what the person set in Settings → Plugins, over the defaults.", inputSchema: z.object({}), annotations: { readOnlyHint: true } },
    async () => text(JSON.stringify(await deps.settings())));

  if (can("preview:read")) {
    server.registerTool("preview_snapshot", {
      description: "The page in the preview: its route, its text, and its interactive elements; with screenshot, a picture of what's on screen too. query narrows the elements to ones that match.",
      inputSchema: z.object({ screenshot: z.boolean().default(false), query: z.string().max(200).optional() }),
      annotations: { readOnlyHint: true },
    }, async ({ screenshot, query }) => {
      try {
        const s = await deps.preview.snapshot({ screenshot, query });
        return { content: [{ type: "text" as const, text: `route: ${s.route}\n${s.text}` }, ...(s.image ? [{ type: "image" as const, data: s.image.data, mimeType: s.image.mimeType }] : [])] };
      } catch (e) {
        return fail((e as Error).message);
      }
    });
    server.registerTool("preview_screenshots", {
      description: "Screenshots of the preview at each width (default 400 and 1440 px), in light and dark mode.",
      inputSchema: z.object({ widths: z.array(z.number().int().min(320).max(2560)).min(1).max(4).default([400, 1440]) }),
      annotations: { readOnlyHint: true },
    }, async ({ widths }) => {
      try {
        const shots = await deps.preview.screenshots(widths);
        return { content: shots.flatMap((v) => [{ type: "text" as const, text: v.label }, { type: "image" as const, data: v.data, mimeType: v.mimeType }]) };
      } catch (e) {
        return fail((e as Error).message);
      }
    });
  }

  if (can("preview:style")) {
    server.registerTool("preview_style", {
      description: "Sets this plugin's CSS in the preview, replacing what it set before (empty removes it). It stays across reloads and pages until changed; the project's files don't change.",
      inputSchema: z.object({ css: z.string().max(200_000) }),
    }, async ({ css }) => {
      await deps.preview.setStyle(css);
      return text(css.trim() ? "Set." : "Removed.");
    });
  }

  return server;
}
