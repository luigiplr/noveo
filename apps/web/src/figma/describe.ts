// A Figma node tree (the REST API's GET /v1/files/:key/nodes) as a compact outline the agent can
// read in a few thousand tokens: one line per node with its auto-layout, size, fills, type and
// text, and component names for instances. A tree too big for the budget is cut at a shallower
// depth, and each cut node says how many children it hides and gives its id to ask for them.
// Kept free of imports so scripts/figma.test.mjs can run it under plain Node.

type Color = { r: number; g: number; b: number; a?: number };
type Paint = { type: string; visible?: boolean; opacity?: number; color?: Color; gradientStops?: { color: Color }[]; boundVariables?: { color?: { id: string } } };
type Effect = { type: string; visible?: boolean; radius?: number; offset?: { x: number; y: number }; color?: Color; spread?: number };
type TypeStyle = { fontFamily?: string; fontWeight?: number; fontSize?: number; lineHeightPx?: number; lineHeightUnit?: string; letterSpacing?: number; textAlignHorizontal?: string; textCase?: string; italic?: boolean };

export type FigmaNode = {
  id: string;
  name: string;
  type: string;
  visible?: boolean;
  children?: FigmaNode[];
  absoluteBoundingBox?: { x: number; y: number; width: number; height: number } | null;
  layoutMode?: "NONE" | "HORIZONTAL" | "VERTICAL" | "GRID";
  layoutWrap?: "NO_WRAP" | "WRAP";
  itemSpacing?: number;
  counterAxisSpacing?: number;
  paddingLeft?: number;
  paddingRight?: number;
  paddingTop?: number;
  paddingBottom?: number;
  primaryAxisAlignItems?: string;
  counterAxisAlignItems?: string;
  layoutSizingHorizontal?: "FIXED" | "HUG" | "FILL";
  layoutSizingVertical?: "FIXED" | "HUG" | "FILL";
  layoutPositioning?: "AUTO" | "ABSOLUTE";
  fills?: Paint[];
  strokes?: Paint[];
  strokeWeight?: number;
  cornerRadius?: number;
  rectangleCornerRadii?: number[];
  effects?: Effect[];
  opacity?: number;
  characters?: string;
  style?: TypeStyle;
  componentId?: string;
  componentProperties?: Record<string, { type: string; value: unknown }>;
  styles?: Record<string, string>;
  boundVariables?: Record<string, unknown>;
};

/** What the nodes endpoint returns beside each document: the components, sets and styles it uses. */
export type FigmaContext = {
  components?: Record<string, { name: string; componentSetId?: string; description?: string }>;
  componentSets?: Record<string, { name: string }>;
  styles?: Record<string, { name: string; styleType: string }>;
  /** Variable ids to names (GET /v1/files/:key/variables/local, where the plan allows it). */
  variables?: Record<string, string>;
};

/** A colour the frame uses, how often, and the style or variable it comes from, if any. */
export type UsedColor = { hex: string; uses: number; name?: string };

export type FrameDescription = { text: string; colors: UsedColor[]; fonts: string[]; nodes: number; depth: number | null };

const ICON_TYPES = new Set(["VECTOR", "BOOLEAN_OPERATION", "STAR", "LINE", "ELLIPSE", "REGULAR_POLYGON"]);
const TEXT_CHARS = 160;
/** About 6,000 tokens. */
const DEFAULT_BUDGET = 24_000;

const round = (n: number) => Math.round(n * 10) / 10;
const hex2 = (n: number) => Math.round(Math.max(0, Math.min(1, n)) * 255).toString(16).padStart(2, "0");

/** #RRGGBB, with /NN% when not opaque. */
export function hexOf(c: Color, opacity = 1): string {
  const a = (c.a ?? 1) * opacity;
  const hex = `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`.toUpperCase();
  return a < 0.995 ? `${hex}/${Math.round(a * 100)}%` : hex;
}

const shown = (n: FigmaNode) => n.visible !== false;

/** Only vector shapes below: an icon or an illustration, which the render shows better than a list of paths. */
function isGraphic(n: FigmaNode): boolean {
  if (ICON_TYPES.has(n.type)) return true;
  if (n.type === "TEXT" || n.layoutMode === "HORIZONTAL" || n.layoutMode === "VERTICAL") return false;
  const kids = (n.children ?? []).filter(shown);
  return (n.type === "GROUP" || n.type === "FRAME" || n.type === "INSTANCE" || n.type === "COMPONENT") && kids.length > 0 && kids.every(isGraphic);
}

function countNodes(n: FigmaNode): number {
  return 1 + (n.children ?? []).filter(shown).reduce((s, c) => s + countNodes(c), 0);
}

class Collector {
  colors = new Map<string, UsedColor>();
  fonts = new Map<string, number>();
  ctx: FigmaContext;
  constructor(ctx: FigmaContext) { this.ctx = ctx; }

  styleName(n: FigmaNode, key: string): string | undefined {
    const id = n.styles?.[key];
    return id ? this.ctx.styles?.[id]?.name : undefined;
  }

  paint(p: Paint, name?: string): string | null {
    if (p.visible === false) return null;
    const variable = p.boundVariables?.color?.id;
    const label = (variable && this.ctx.variables?.[variable]) || name;
    if (p.type === "SOLID" && p.color) {
      const hex = hexOf(p.color, p.opacity ?? 1);
      const seen = this.colors.get(hex);
      if (seen) { seen.uses++; seen.name ??= label; } else this.colors.set(hex, { hex, uses: 1, ...(label ? { name: label } : {}) });
      return label ? `${hex} {${label}}` : hex;
    }
    if (p.type.startsWith("GRADIENT_")) return `${p.type.slice(9).toLowerCase()} gradient ${(p.gradientStops ?? []).map((s) => hexOf(s.color)).join("→")}`;
    if (p.type === "IMAGE") return "image";
    return p.type.toLowerCase();
  }
}

const ALIGN: Record<string, string> = { MIN: "start", CENTER: "center", MAX: "end", SPACE_BETWEEN: "between", BASELINE: "baseline" };

function sizing(n: FigmaNode): string {
  const box = n.absoluteBoundingBox;
  const w = n.layoutSizingHorizontal === "FILL" ? "fill" : n.layoutSizingHorizontal === "HUG" ? "hug" : box ? String(round(box.width)) : "?";
  const h = n.layoutSizingVertical === "FILL" ? "fill" : n.layoutSizingVertical === "HUG" ? "hug" : box ? String(round(box.height)) : "?";
  // A hug or fill side still says its size now, so proportions stay readable.
  const now = box && (w === "fill" || w === "hug" || h === "fill" || h === "hug") ? ` (${round(box.width)}×${round(box.height)})` : "";
  return `${w}×${h}${now}`;
}

function layout(n: FigmaNode): string[] {
  const out: string[] = [];
  if (n.layoutMode === "HORIZONTAL" || n.layoutMode === "VERTICAL" || n.layoutMode === "GRID") {
    out.push(n.layoutMode === "HORIZONTAL" ? "row" : n.layoutMode === "VERTICAL" ? "col" : "grid");
    if (n.layoutWrap === "WRAP") out.push("wrap");
    if (n.itemSpacing) out.push(`gap ${round(n.itemSpacing)}${n.layoutWrap === "WRAP" && n.counterAxisSpacing ? `/${round(n.counterAxisSpacing)}` : ""}`);
    const pad = [n.paddingTop, n.paddingRight, n.paddingBottom, n.paddingLeft].map((p) => round(p ?? 0));
    if (pad.some(Boolean)) out.push(`pad ${pad.every((p) => p === pad[0]) ? pad[0] : pad[0] === pad[2] && pad[1] === pad[3] ? `${pad[0]} ${pad[1]}` : pad.join(" ")}`);
    const main = ALIGN[n.primaryAxisAlignItems ?? "MIN"] ?? "start";
    const cross = ALIGN[n.counterAxisAlignItems ?? "MIN"] ?? "start";
    if (main !== "start" || cross !== "start") out.push(`align ${main}/${cross}`);
  }
  if (n.layoutPositioning === "ABSOLUTE") out.push("absolute");
  return out;
}

function looks(n: FigmaNode, c: Collector): string[] {
  const out: string[] = [];
  const fills = (n.fills ?? []).map((p) => c.paint(p, c.styleName(n, "fill") ?? c.styleName(n, "fills"))).filter(Boolean);
  if (fills.length && n.type !== "TEXT") out.push(`fill ${fills.join(" + ")}`);
  const strokes = (n.strokes ?? []).map((p) => c.paint(p, c.styleName(n, "stroke") ?? c.styleName(n, "strokes"))).filter(Boolean);
  if (strokes.length && n.strokeWeight) out.push(`border ${round(n.strokeWeight)} ${strokes.join(" + ")}`);
  const radii = n.rectangleCornerRadii;
  if (radii && radii.some((r) => r !== radii[0])) out.push(`radius ${radii.map(round).join(" ")}`);
  else if (n.cornerRadius) out.push(`radius ${round(n.cornerRadius)}`);
  for (const e of n.effects ?? []) {
    if (e.visible === false) continue;
    if (e.type === "DROP_SHADOW" || e.type === "INNER_SHADOW") out.push(`${e.type === "INNER_SHADOW" ? "inset " : ""}shadow ${round(e.offset?.x ?? 0)} ${round(e.offset?.y ?? 0)} ${round(e.radius ?? 0)}${e.spread ? ` ${round(e.spread)}` : ""} ${e.color ? hexOf(e.color) : ""}`.trim());
    else if (e.type === "LAYER_BLUR" || e.type === "BACKGROUND_BLUR") out.push(`${e.type === "BACKGROUND_BLUR" ? "backdrop-" : ""}blur ${round(e.radius ?? 0)}`);
  }
  if (n.opacity !== undefined && n.opacity < 0.995) out.push(`opacity ${Math.round(n.opacity * 100)}%`);
  return out;
}

function text(n: FigmaNode, c: Collector): string[] {
  const s = n.style ?? {};
  const out: string[] = [];
  const styleName = c.styleName(n, "text");
  const font = [s.fontFamily, s.fontSize && `${round(s.fontSize)}${s.lineHeightPx ? `/${round(s.lineHeightPx)}` : ""}`, s.fontWeight && s.fontWeight !== 400 ? String(s.fontWeight) : "", s.italic ? "italic" : ""].filter(Boolean).join(" ");
  if (font) out.push(styleName ? `${font} {${styleName}}` : font);
  if (s.fontFamily) c.fonts.set(s.fontFamily, (c.fonts.get(s.fontFamily) ?? 0) + 1);
  if (s.letterSpacing && Math.abs(s.letterSpacing) > 0.05) out.push(`tracking ${round(s.letterSpacing)}`);
  if (s.textAlignHorizontal && s.textAlignHorizontal !== "LEFT") out.push(s.textAlignHorizontal.toLowerCase());
  if (s.textCase && s.textCase !== "ORIGINAL") out.push(s.textCase.toLowerCase());
  const fill = (n.fills ?? []).map((p) => c.paint(p, c.styleName(n, "fill") ?? c.styleName(n, "fills"))).filter(Boolean);
  if (fill.length) out.push(fill.join(" + "));
  const chars = (n.characters ?? "").replace(/\s+/g, " ").trim();
  out.push(JSON.stringify(chars.length > TEXT_CHARS ? `${chars.slice(0, TEXT_CHARS)}…` : chars));
  return out;
}

function instance(n: FigmaNode, ctx: FigmaContext): string | null {
  const comp = n.componentId ? ctx.components?.[n.componentId] : undefined;
  if (!comp) return null;
  const set = comp.componentSetId ? ctx.componentSets?.[comp.componentSetId]?.name : undefined;
  const props = Object.entries(n.componentProperties ?? {})
    .filter(([, p]) => p.type === "VARIANT" || p.type === "BOOLEAN" || p.type === "TEXT")
    .map(([k, p]) => `${k.replace(/#\d+:\d+$/, "")}=${typeof p.value === "string" ? p.value.slice(0, 40) : String(p.value)}`);
  const name = set ?? comp.name;
  return `of ${JSON.stringify(name)}${props.length ? ` (${props.join(", ")})` : set ? ` (${comp.name})` : ""}`;
}

function line(n: FigmaNode, c: Collector, ctx: FigmaContext): string {
  const kind = n.type === "TEXT" ? "text" : isGraphic(n) && n.type !== "INSTANCE" ? "graphic" : n.type.toLowerCase().replace(/_/g, "-");
  const parts = [kind, JSON.stringify(n.name.slice(0, 60))];
  if (n.type !== "TEXT") parts.push(`[${n.id}]`);
  if (n.type === "INSTANCE") { const of = instance(n, ctx); if (of) parts.push(of); }
  if (n.type === "COMPONENT" || n.type === "COMPONENT_SET") parts.push("(component)");
  parts.push(sizing(n), ...layout(n));
  if (n.type === "TEXT") parts.push(...text(n, c));
  else parts.push(...looks(n, c));
  return parts.join(" ");
}

/** Lines for the tree down to maxDepth (null: all of it), within budget characters, or null when it doesn't fit. */
function render(root: FigmaNode, ctx: FigmaContext, maxDepth: number | null, budget: number): { lines: string[]; c: Collector } | null {
  const c = new Collector(ctx);
  const lines: string[] = [];
  let size = 0;
  const walk = (n: FigmaNode, depth: number): boolean => {
    const graphic = isGraphic(n);
    const kids = graphic ? [] : (n.children ?? []).filter(shown);
    const cut = maxDepth !== null && depth >= maxDepth && kids.length > 0;
    const hidden = cut ? kids.reduce((s, k) => s + countNodes(k), 0) : 0;
    const l = `${"  ".repeat(depth)}${line(n, c, ctx)}${cut ? ` … ${hidden} more inside` : ""}`;
    size += l.length + 1;
    if (size > budget) return false;
    lines.push(l);
    if (cut) return true;
    for (const k of kids) if (!walk(k, depth + 1)) return false;
    return true;
  };
  return walk(root, 0) ? { lines, c } : null;
}

/** The frame as an outline that fits the budget, cut shallower when it must be. */
export function describeFrame(root: FigmaNode, ctx: FigmaContext = {}, budget = DEFAULT_BUDGET): FrameDescription {
  const nodes = countNodes(root);
  let depth: number | null = null;
  let out = render(root, ctx, null, budget);
  if (!out) {
    // The deepest cut that fits; a frame whose first level alone is over budget keeps what fits.
    let max = 1;
    const deepest = (n: FigmaNode, d: number): void => { max = Math.max(max, d); for (const k of n.children ?? []) deepest(k, d + 1); };
    deepest(root, 0);
    for (depth = max - 1; depth >= 1 && !out; depth--) out = render(root, ctx, depth, budget);
    depth = out ? depth + 1 : 1;
    out ??= render(root, ctx, 1, Number.POSITIVE_INFINITY)!;
    let size = 0;
    const kept = out.lines.filter((l) => (size += l.length + 1) <= budget);
    if (kept.length < out.lines.length) kept.push(`… ${out.lines.length - kept.length} more rows left out`);
    out = { lines: kept, c: out.c };
  }
  const colors = [...out.c.colors.values()].sort((a, b) => b.uses - a.uses);
  const fonts = [...out.c.fonts.entries()].sort((a, b) => b[1] - a[1]).map(([f]) => f);
  return { text: out.lines.join("\n"), colors, fonts, nodes, depth };
}
