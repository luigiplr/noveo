// figma_frame: a Figma frame, read with the visitor's own token (Settings → Figma, src/figma/
// account.ts) straight from this tab to api.figma.com. The agent gets the frame as a compact
// layout outline (src/figma/describe.ts), its colours matched to the project's tokens
// (src/figma/tokens.ts), and a PNG render, saved under design/figma/ and shown to it.
import type { HostTool } from "./types";
import type { FigmaContext, FigmaNode } from "@/figma/describe";

const DIR = "design/figma";
/** The render's longest side, in px: enough to read, small enough to send to the model. */
const RENDER_PX = 1600;
/** Renders over this stay saved but aren't sent to the model. */
const INLINE_BYTES = 3.5 * 2 ** 20;
/** Frame types worth building; a page's other layers (notes, loose shapes) are left out of a pick list. */
const FRAMES = new Set(["FRAME", "COMPONENT", "COMPONENT_SET", "SECTION", "INSTANCE", "GROUP"]);

const NOT_CONNECTED = "Figma isn't connected. Ask the user to connect it in Settings → Figma (a personal access token from their Figma settings), then call figma_frame again.";

type NodesResponse = { name: string; nodes: Record<string, ({ document: FigmaNode } & FigmaContext) | null> };
type FileResponse = { name: string; document: FigmaNode };

export function figmaFrameTool(changed: (path: string) => void): HostTool {
  const tool: HostTool = {
    name: "figma_frame",
    description: "Reads a frame from a figma.com link with the user's Figma account: its layout tree (auto-layout, sizes, colours, type, text, component names), which colours match the project's tokens, and a PNG render saved in design/figma/ that you see. Call it when the user shares a Figma link, then read ~/.factory/skills/figma/SKILL.md and build the frame with the project's stack. For a large frame, call again with a child's node_id for detail.",
    idempotent: true,
    writes: true,
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "The figma.com link (design, file, proto, board or branch link), ideally with ?node-id=." },
        node_id: { type: "string", description: "A node to read instead of the link's, such as \"12:34\" from an earlier outline." },
      },
      required: ["url"],
    },
    async execute(input, { signal }) {
      const { url, node_id: nodeArg } = input as { url?: unknown; node_id?: unknown };
      const [{ parseFigmaUrl, normalizeNodeId }, { loadFigma }, { figmaGet }] = await Promise.all([import("@/figma/url"), import("@/figma/account"), import("@/figma/api")]);
      const link = parseFigmaUrl(String(url ?? ""));
      if (!link) throw new Error("That isn't a Figma file link. It should look like https://www.figma.com/design/<file>/<name>?node-id=1-2.");
      const account = await loadFigma();
      if (!account) return NOT_CONNECTED;
      const token = account.token;
      const key = link.fileKey;
      let nodeId = nodeArg ? normalizeNodeId(String(nodeArg)) : link.nodeId;
      if (nodeArg && !nodeId) throw new Error(`"${String(nodeArg)}" isn't a Figma node id (it looks like 12:34).`);

      // No node in the link: one frame is the frame; more are listed for the agent to pick.
      if (!nodeId) {
        const file = await figmaGet<FileResponse>(token, `/v1/files/${key}?depth=2`, signal);
        const pick = pickFrame(file.document);
        if (typeof pick === "string") return `"${file.name}" has several frames. Ask the user which one, or call figma_frame again with its node_id:\n${pick}`;
        if (!pick) return `"${file.name}" has no frames to read.`;
        nodeId = pick.id;
      }

      const res = await figmaGet<NodesResponse>(token, `/v1/files/${key}/nodes?ids=${encodeURIComponent(nodeId)}`, signal);
      const entry = res.nodes[nodeId];
      if (!entry) throw new Error(`Figma has no node ${nodeId} in "${res.name}".`);
      const root = entry.document;
      if (root.type === "CANVAS" || root.type === "DOCUMENT") {
        const pick = pickFrame(root);
        if (typeof pick === "string") return `${nodeId} is the page "${root.name}". Call figma_frame again with one of its frames:\n${pick}`;
        if (!pick) return `The page "${root.name}" has no frames to read.`;
        return tool.execute({ url, node_id: pick.id }, { signal });
      }

      const { describeFrame } = await import("@/figma/describe");
      // Variable names need the variables API, which only some Figma plans have; without it, colours show as hex.
      const variables = JSON.stringify(root).includes('"boundVariables"') ? await variableNames(token, key, signal) : undefined;
      const outline = describeFrame(root, { ...entry, ...(variables ? { variables } : {}) });
      const [tokens, render] = await Promise.all([tokenLines(outline.colors).catch(() => ""), renderFrame(token, key, root, signal).catch((e: unknown) => ({ error: (e as Error).message }))]);

      let saved = "";
      let image: { data: string; mimeType: string } | null = null;
      if ("bytes" in render) {
        const [{ writeFile }, { slugOf }, { toBase64 }] = await Promise.all([import("@/linux"), import("./imageApi"), import("@noveo/protocol")]);
        const path = `${DIR}/${slugOf(root.name || "frame")}-${nodeId.replace(/[^0-9a-z]+/gi, "-")}.png`;
        await writeFile(path, render.bytes);
        changed(path);
        saved = `Render: ${path} (${Math.round(render.bytes.length / 1024)} KB), a reference for building it; don't ship it in the app.`;
        if (render.bytes.length <= INLINE_BYTES) image = { data: toBase64(render.bytes), mimeType: "image/png" };
        else saved += " It's too large to show here; call again with a smaller child frame to see one.";
      } else saved = `No render: ${render.error}`;

      const box = root.absoluteBoundingBox;
      const text = [
        `Figma: "${root.name}" [${nodeId}] in "${res.name}"${box ? `, ${Math.round(box.width)}×${Math.round(box.height)}` : ""}, ${outline.nodes} layers.`,
        saved,
        `Outline (px; row/col = auto-layout with gap and pad top right bottom left; W×H as fixed px, hug or fill; [id] to read a part alone)${outline.depth ? `, cut at depth ${outline.depth} to fit` : ""}:`,
        outline.text,
        outline.fonts.length ? `Fonts: ${outline.fonts.slice(0, 6).join(", ")}.` : "",
        tokens,
        "Next: read ~/.factory/skills/figma/SKILL.md, then build it with the project's components and tokens.",
      ].filter(Boolean).join("\n\n");
      return image ? { type: "libfx.tool-result", text, images: [image] } : text;
    },
  };
  return tool;
}

/** The one frame of a page or file, or a list to choose from (one line each), or null for none. */
function pickFrame(root: FigmaNode): FigmaNode | string | null {
  const pages = root.type === "DOCUMENT" ? (root.children ?? []) : [root];
  const frames = pages.flatMap((p) => (p.children ?? []).filter((n) => n.visible !== false && FRAMES.has(n.type)).map((n) => ({ page: p.name, n })));
  if (frames.length <= 1) return frames[0]?.n ?? null;
  const lines = frames.slice(0, 40).map(({ page, n }) => `- ${n.id}: "${n.name}"${pages.length > 1 ? ` on "${page}"` : ""}${n.absoluteBoundingBox ? `, ${Math.round(n.absoluteBoundingBox.width)}×${Math.round(n.absoluteBoundingBox.height)}` : ""}`);
  if (frames.length > 40) lines.push(`… ${frames.length - 40} more`);
  return lines.join("\n");
}

async function variableNames(token: string, key: string, signal?: AbortSignal): Promise<Record<string, string> | undefined> {
  const { figmaGet } = await import("@/figma/api");
  try {
    const r = await figmaGet<{ meta?: { variables?: Record<string, { name: string }> } }>(token, `/v1/files/${key}/variables/local`, signal);
    return Object.fromEntries(Object.entries(r.meta?.variables ?? {}).map(([id, v]) => [id, v.name]));
  } catch {
    return undefined;
  }
}

/** The frame as a PNG from Figma's images endpoint, scaled so its longest side is about RENDER_PX. */
async function renderFrame(token: string, key: string, root: FigmaNode, signal?: AbortSignal): Promise<{ bytes: Uint8Array }> {
  const [{ figmaGet }, { fetchRemoteImage }, { beyondBrowser, netFetch }] = await Promise.all([import("@/figma/api"), import("./imageAsset"), import("@/net")]);
  const box = root.absoluteBoundingBox;
  const longest = box ? Math.max(box.width, box.height) : RENDER_PX;
  const scale = Math.min(2, Math.max(0.05, RENDER_PX / Math.max(1, longest)));
  const r = await figmaGet<{ err?: string | null; images: Record<string, string | null> }>(token, `/v1/images/${key}?ids=${encodeURIComponent(root.id)}&format=png&scale=${scale.toFixed(3)}`, signal);
  const src = r.images[root.id];
  if (!src) throw new Error(r.err || "Figma couldn't render this frame.");
  // The render sits on Figma's image storage; a host that blocks the tab goes through the extension or Relay.
  const image = await fetchRemoteImage(src, netFetch, beyondBrowser, signal);
  return { bytes: image.bytes };
}

/** The frame's colours against the project's CSS colour tokens, as a few lines. */
async function tokenLines(colors: { hex: string; uses: number; name?: string }[]): Promise<string> {
  if (!colors.length) return "";
  const [{ listFiles, readFile }, { cssColorTokens, matchColors, tokenUse }] = await Promise.all([import("@/linux"), import("@/figma/tokens")]);
  const css = (await listFiles()).filter((f) => f.endsWith(".css") && !/(^|\/)(dist|build|out|public)\//.test(f)).slice(0, 12);
  const texts = await Promise.all(css.map((f) => readFile(f)));
  const tokens = cssColorTokens(texts.filter(Boolean).join("\n").slice(0, 400_000));
  const top = colors.slice(0, 16);
  const label = (c: { hex: string; uses: number; name?: string }) => `${c.hex}${c.name ? ` {${c.name}}` : ""} ×${c.uses}`;
  if (!tokens.length) return `Colours (most used first): ${top.map(label).join(", ")}. The project has no CSS colour tokens yet: add these as theme tokens rather than hex in components.`;
  const matched = matchColors(top, tokens);
  const lines = matched.map(({ color, token }) => `- ${label(color)} → ${token ? `${token.name} (${token.hex}), use ${tokenUse(token)}` : "no token; add one or use the nearest"}`);
  return `Colours and the project's tokens (${tokens.length} found in ${css.length} CSS file${css.length === 1 ? "" : "s"}):\n${lines.join("\n")}`;
}
