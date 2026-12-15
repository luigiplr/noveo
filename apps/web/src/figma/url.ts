// Figma links: which file (a branch is a file of its own) and which node they point at.
// Kept free of imports so scripts/figma.test.mjs can run it under plain Node.

export type FigmaLink = {
  /** The key the REST API takes: the branch's own key for a branch link. */
  fileKey: string;
  /** "1:2" (the API's form), or null for the whole file. */
  nodeId: string | null;
  /** design, file, proto, board (FigJam) or slides. */
  type: string;
};

/** Link types the REST API can read. Make, Sites and community pages aren't files it serves. */
const TYPES = new Set(["design", "file", "proto", "board", "slides", "deck"]);

const FIGMA_HOST = /^(?:[a-z0-9-]+\.)*figma\.com$/i;

/** A figma.com link as the file and node it names, or null when it isn't one the API can read. */
export function parseFigmaUrl(input: string): FigmaLink | null {
  let url: URL;
  const raw = input.trim();
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (!FIGMA_HOST.test(url.hostname)) return null;
  // An embed carries the real link in ?url=.
  const embedded = url.searchParams.get("url");
  if (url.pathname.replace(/\/+$/, "") === "/embed" && embedded) return embedded.includes("figma.com/embed") ? null : parseFigmaUrl(embedded);
  const [type, key, ...rest] = url.pathname.split("/").filter(Boolean);
  if (!type || !key || !TYPES.has(type)) return null;
  const fileKey = rest[0] === "branch" && rest[1] ? rest[1] : key;
  if (!/^[A-Za-z0-9]{6,64}$/.test(fileKey)) return null;
  // URLSearchParams has already decoded %3A; links write "1-2" for the API's "1:2".
  const node = url.searchParams.get("node-id") ?? url.searchParams.get("starting-point-node-id");
  return { fileKey, nodeId: node ? normalizeNodeId(node) : null, type };
}

/** "1-2", "1%3A2" or "1:2" as the API's "1:2"; instance ids ("I1-2;3-4") too. Null when it isn't an id. */
export function normalizeNodeId(id: string): string | null {
  let s = id.trim();
  try { s = decodeURIComponent(s); } catch {}
  s = s.replaceAll("-", ":");
  return /^I?\d+:\d+(?:;\d+:\d+)*$/.test(s) ? s : null;
}

/** The first Figma file link in some text (a pasted message), with the text of the link. */
export function findFigmaUrl(text: string): { url: string; link: FigmaLink } | null {
  for (const m of text.matchAll(/(?:https?:\/\/)?(?:[a-z0-9-]+\.)*figma\.com\/[^\s<>"'`)\]]+/gi)) {
    const link = parseFigmaUrl(m[0]);
    if (link) return { url: m[0], link };
  }
  return null;
}
