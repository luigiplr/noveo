// The design panel: the picked element's text, type, colours, spacing, size, border, effects,
// layout and image, each a control over its Tailwind classes. A change shows on the page at once
// and is written into the source (src/ui/design/session.ts); what can't be written is offered to
// the agent. Loaded with the picker, over the preview.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import AlignCenter from "lucide-react/icons/text-align-center";
import AlignJustify from "lucide-react/icons/text-align-justify";
import AlignLeft from "lucide-react/icons/text-align-start";
import AlignRight from "lucide-react/icons/text-align-end";
import ArrowDown from "lucide-react/icons/arrow-down";
import ArrowRight from "lucide-react/icons/arrow-right";
import Check from "lucide-react/icons/check";
import ChevronRight from "lucide-react/icons/chevron-right";
import CornerDownRight from "lucide-react/icons/corner-down-right";
import MessageSquare from "lucide-react/icons/message-square";
import Redo2 from "lucide-react/icons/redo-2";
import Undo2 from "lucide-react/icons/undo-2";
import X from "lucide-react/icons/x";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { askTheAgent, redo, setElementText, setImage, setProp, setSpacing, undo, useDesign, type DesignView } from "@/ui/design/session";
import { ALIGNS, BORDER_WIDTHS, DISPLAYS, FONT_SIZES, FONT_WEIGHTS, JUSTIFIES, RADII, SHADOWS, sizeValue, stepOf, type Prop } from "@/ui/design/tailwind";
import type { EditError } from "@/ui/quickEdit";
import { deselect } from "@/ui/inspect";
import { cn } from "@/ui/utils";
import { ColorField, CommitInput, Row, Section, SpacingBox, StepInput, ValueSelect } from "./controls";
import { Spinner } from "@/components/ui/spinner";
import { useCollab, type Peer } from "@/collab/session";
import { routeOf, selectorOf } from "@/comments/anchor";

/** Why a change stays on the page and goes to the agent, in a few words. */
const WHY: Record<EditError, string> = {
  "not-found": "Can't find this in the code",
  changed: "The code changed. Select it again",
  "dynamic-class": "Its classes are set in code",
  "dynamic-text": "This text comes from code",
  "dynamic-attr": "This image is set in code",
  empty: "Text can't be empty",
};

/** The panel's width (17.5rem) and its gap from the edge, in px. */
const PANEL_PX = 296;
/** Docked beside the preview once the two together are at least this wide (the preview keeps ~480px). */
const DOCK_PX = 760;
const MOD = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";
const label = (v: string) => (v === "DEFAULT" ? "Base" : v);
const opts = (vs: string[], extra: string[] = []) => [...vs, ...extra.filter((e) => !vs.includes(e))].map((v) => [v, label(v)] as [string, string]);

export default function DesignPanel({ row }: { row: RefObject<HTMLElement | null> }) {
  const d = useDesign();
  const docked = useWide(row, DOCK_PX);
  if (!d) return null;
  return <Panel d={d} docked={docked} />;
}

/** Whether the element is at least `min` px wide, followed as it resizes. */
function useWide(ref: RefObject<HTMLElement | null>, min: number): boolean {
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // oxlint-disable-next-line react/set-state-in-effect -- it measures the pane, before paint
    setWide(el.clientWidth >= min);
    const ro = new ResizeObserver(([e]) => setWide((e?.contentRect.width ?? 0) >= min));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, min]);
  return wide;
}

/** Someone else in a shared session who picked this element before you did, or null. */
function useEditor(el: HTMLElement): Peer | null {
  const peers = useCollab((s) => s.peers);
  if (peers.length < 2) return null;
  let route = "/";
  try { route = routeOf(el.ownerDocument.location.pathname); } catch {}
  const mine = selectorOf(el);
  const myAt = peers.find((p) => p.self)?.pick?.at ?? Infinity;
  return peers.find((p) => !p.self && p.pick?.selector === mine && p.pick.route === route && p.pick.at < myAt) ?? null;
}

function Panel({ d, docked }: { d: DesignView; docked: boolean }) {
  // Docked on the right, and moved to the left only when it would cover the picked element.
  const [side, setSide] = useState<"left" | "right">("right");
  useLayoutEffect(() => {
    const r = d.el.getBoundingClientRect(), w = d.el.ownerDocument.documentElement.clientWidth, mid = r.left + r.width / 2;
    const covers = (s: "left" | "right") => (s === "right" ? mid > w - PANEL_PX : mid < PANEL_PX);
    // oxlint-disable-next-line react/set-state-in-effect -- it measures the page, before paint
    setSide((s) => (covers(s) && !covers(s === "right" ? "left" : "right") ? (s === "right" ? "left" : "right") : s));
  }, [d.el]);
  const read = (p: Prop) => d.tools.read(d.classes, p);
  const c = d.computed;
  const flex = /flex/.test(c.display), grid = /grid/.test(c.display);
  const padding = d.tools.sides(d.classes, "p"), margin = d.tools.sides(d.classes, "m");
  const editor = useEditor(d.el);
  // What an edit here also changes. Why one can't be saved shows only once there is one (Footer).
  const note = d.status === "finding" ? null : d.shared ? `Edits the ${d.shared} component` : d.repeated ? "Changes every item in this list" : null;

  return (
    // Keys typed anywhere in the panel are handled here: undo, and nudging the selection.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      role="region"
      aria-label="Design"
      onKeyDown={(e) => {
        const t = e.target as HTMLElement;
        const field = /^(INPUT|TEXTAREA)$/.test(t.tagName);
        if ((e.metaKey || e.ctrlKey) && /^[zy]$/i.test(e.key) && !field) {
          e.preventDefault();
          void (e.shiftKey || e.key.toLowerCase() === "y" ? redo() : undo());
        }
      }}
      className={cn(
        "flex w-[17.5rem] flex-col overflow-hidden bg-popover text-popover-foreground",
        // Docked beside the preview when there's room; floating, it ends above the markup bar (MarkupBar.tsx) so Done stays in reach.
        docked
          ? "relative z-40 shrink-0 border-l"
          : cn("absolute top-2 bottom-14 z-40 max-w-[calc(100%-1rem)] rounded-xl border shadow-lg animate-in fade-in duration-150", side === "right" ? "right-2 slide-in-from-right-1" : "left-2 slide-in-from-left-1"),
      )}
    >
      <Header d={d} />
      {editor && (
        <p className="flex items-center gap-2 border-b px-3 py-2 text-xs">
          <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-full text-2xs font-semibold text-black/80" style={{ background: editor.color }}>{(editor.name.trim()[0] ?? "?").toUpperCase()}</span>
          <span className="min-w-0 flex-1 truncate">{editor.name} is editing this</span>
        </p>
      )}
      {note && <p className="border-b px-3 py-1.5 text-2xs text-muted-foreground">{note}</p>}
      <ScrollArea className="min-h-0 flex-1">
        <div className={cn("flex flex-col", editor && "opacity-50")} inert={!!editor}>
          {d.text !== null && <TextSection d={d} />}
          {d.tag !== "img" && (
            <Section title="Text style">
              <Row label="Size">
                <ValueSelect label="Font size" value={read("fontSize")} hint={c.fontSize} options={opts(FONT_SIZES, d.names.text)} onChange={(v) => setProp("fontSize", v)} />
              </Row>
              <Row label="Weight">
                <ValueSelect label="Font weight" value={read("fontWeight")} hint={c.fontWeight} options={FONT_WEIGHTS} onChange={(v) => setProp("fontWeight", v)} />
              </Row>
              <Row label="Align">
                <ToggleGroup type="single" variant="outline" size="sm" value={read("textAlign") ?? ""} onValueChange={(v) => setProp("textAlign", v || null)} className="w-full">
                  {([["left", AlignLeft, "Align left"], ["center", AlignCenter, "Align center"], ["right", AlignRight, "Align right"], ["justify", AlignJustify, "Justify"]] as const).map(([v, Icon, name]) => (
                    <ToggleGroupItem key={v} value={v} aria-label={name} className="h-7 flex-1 px-0"><Icon className="size-3.5" /></ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </Row>
              <Row label="Colour">
                <ColorField label="Text colour" value={read("textColor")} computed={c.color} colors={d.colors} onChange={(v) => setProp("textColor", v)} />
              </Row>
            </Section>
          )}
          <Section title="Fill">
            <Row label="Background">
              <ColorField label="Background" value={read("bgColor")} computed={c.backgroundColor} colors={d.colors} onChange={(v) => setProp("bgColor", v)} />
            </Row>
          </Section>
          <Section title="Spacing">
            <SpacingBox padding={padding} margin={margin} computed={c} size={d.size} onChange={(k, s, v) => setSpacing(k, s, v)} />
            {(flex || grid) && (
              <Row label="Gap">
                <StepInput label="Gap" value={read("gap")} hint={stepOf(c.gap)} onChange={(v) => setProp("gap", v)} className="h-7 w-full border border-input text-left" />
              </Row>
            )}
          </Section>
          <Section title="Size">
            <div className="grid grid-cols-2 gap-2">
              {(["w", "h"] as const).map((p) => (
                <label key={p} className="flex items-center gap-1.5 rounded-md border border-input pl-2 text-xs text-muted-foreground dark:bg-input/30">
                  {p === "w" ? "W" : "H"}
                  <StepInput label={p === "w" ? "Width" : "Height"} value={read(p)} hint={`${p === "w" ? d.size.w : d.size.h}px`} parse={sizeValue} onChange={(v) => setProp(p, v)} className="h-7 text-left text-foreground" />
                </label>
              ))}
            </div>
          </Section>
          <Section title="Border">
            <Row label="Width">
              <ValueSelect label="Border width" value={read("borderWidth")} hint={c.borderTopWidth} options={BORDER_WIDTHS.map((v) => [v, `${v}px`])} onChange={(v) => setProp("borderWidth", v)} />
            </Row>
            <Row label="Colour">
              <ColorField label="Border colour" value={read("borderColor")} computed={c.borderTopColor} colors={d.colors} onChange={(v) => setProp("borderColor", v)} />
            </Row>
            <Row label="Radius">
              <ValueSelect label="Corner radius" value={read("radius")} hint={c.borderRadius} options={opts(RADII, d.names.radius)} onChange={(v) => setProp("radius", v)} />
            </Row>
          </Section>
          <Section title="Effects">
            <Row label="Shadow">
              <ValueSelect label="Shadow" value={read("shadow")} hint={c.boxShadow === "none" ? "None" : undefined} options={opts(SHADOWS, d.names.shadow)} onChange={(v) => setProp("shadow", v)} />
            </Row>
            <Row label="Opacity">
              <Opacity value={read("opacity")} computed={c.opacity} />
            </Row>
          </Section>
          <Section title="Layout">
            <Row label="Display">
              <ValueSelect label="Display" value={read("display")} hint={c.display} options={DISPLAYS} onChange={(v) => setProp("display", v)} />
            </Row>
            {flex && (
              <>
                <Row label="Direction">
                  <ToggleGroup type="single" variant="outline" size="sm" value={read("flexDir") ?? ""} onValueChange={(v) => setProp("flexDir", v || null)} className="w-full">
                    <ToggleGroupItem value="row" aria-label="In a row" className="h-7 flex-1 px-0"><ArrowRight className="size-3.5" /></ToggleGroupItem>
                    <ToggleGroupItem value="col" aria-label="In a column" className="h-7 flex-1 px-0"><ArrowDown className="size-3.5" /></ToggleGroupItem>
                  </ToggleGroup>
                </Row>
                <Row label="Align">
                  <ValueSelect label="Align items" value={read("items")} hint={c.alignItems} options={ALIGNS} onChange={(v) => setProp("items", v)} />
                </Row>
                <Row label="Justify">
                  <ValueSelect label="Justify content" value={read("justify")} hint={c.justifyContent} options={JUSTIFIES} onChange={(v) => setProp("justify", v)} />
                </Row>
              </>
            )}
          </Section>
          {d.image && (
            <Section title="Image">
              <Row label="Source" htmlFor="design-src">
                <CommitInput id="design-src" label="Image source" value={d.image.src} placeholder="/photo.jpg" onCommit={(v) => v.trim() && setImage("src", v.trim())} />
              </Row>
              <Row label="Alt text" htmlFor="design-alt">
                <CommitInput id="design-alt" label="Alt text" value={d.image.alt} placeholder="What it shows" onCommit={(v) => setImage("alt", v)} />
              </Row>
              {d.imageLock && <p className="text-2xs text-muted-foreground">{WHY[d.imageLock]}</p>}
            </Section>
          )}
        </div>
      </ScrollArea>
      <Footer d={d} />
    </div>
  );
}

function Header({ d }: { d: DesignView }) {
  return (
    <div className="flex flex-col gap-1 border-b px-3 pt-2.5 pb-2">
      {d.crumbs.length > 0 && (
        <nav aria-label="Parents" className="-mx-1 flex min-w-0 items-center overflow-x-auto text-2xs text-muted-foreground [scrollbar-width:none]">
          {d.crumbs.slice(-3).map((c, i) => (
            <span key={i} className="flex shrink-0 items-center">
              <button type="button" onClick={() => d.pick(c.el)} className="max-w-[7rem] truncate rounded px-1 py-0.5 outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40">
                {c.label}
              </button>
              <ChevronRight className="size-3 shrink-0 opacity-60" />
            </span>
          ))}
        </nav>
      )}
      <div className="flex min-w-0 items-center gap-1">
        <h2 className="min-w-0 flex-1 truncate text-ui font-medium">{d.label}</h2>
        {d.kids.length > 0 && (
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="size-7 text-muted-foreground" aria-label="Select a child"><CornerDownRight className="size-3.5" /></Button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent>Select a child</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end" className="max-h-72 w-56 overflow-y-auto">
              {d.kids.map((k, i) => <DropdownMenuItem key={i} onSelect={() => d.pick(k.el)} className="text-xs"><span className="truncate">{k.label}</span></DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <IconButton label="Undo" keys={`${MOD}Z`} onClick={() => void undo()} disabled={!d.canUndo}><Undo2 className="size-3.5" /></IconButton>
        <IconButton label="Redo" keys={MOD === "⌘" ? "⇧⌘Z" : "Ctrl+Y"} onClick={() => void redo()} disabled={!d.canRedo}><Redo2 className="size-3.5" /></IconButton>
        <IconButton label="Close" keys="Esc" onClick={deselect}><X className="size-3.5" /></IconButton>
      </div>
    </div>
  );
}

function IconButton({ label, keys, onClick, disabled, children }: { label: string; keys?: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" className="size-7 text-muted-foreground hover:text-foreground" aria-label={label} onClick={onClick} disabled={disabled}>{children}</Button>
      </TooltipTrigger>
      <TooltipContent>{label}{keys && <span className="ml-1.5 opacity-60">{keys}</span>}</TooltipContent>
    </Tooltip>
  );
}

/** The element's text, live on the page as it is typed. */
function TextSection({ d }: { d: DesignView }) {
  const [value, setValue] = useState(d.text ?? "");
  const typing = useRef(false);
  // Follows the page (an undo, a hot reload) except while it is being typed in.
  useEffect(() => { if (!typing.current) setValue(d.text ?? ""); }, [d.text]);
  return (
    <Section title="Text">
      <Textarea
        aria-label="Text"
        value={value}
        rows={2}
        onFocus={() => { typing.current = true; }}
        onBlur={() => { typing.current = false; setValue(d.text ?? ""); }}
        onChange={(e) => { setValue(e.target.value); setElementText(e.target.value); }}
        className="min-h-14 resize-none px-2 py-1.5 text-xs md:text-xs"
      />
    </Section>
  );
}

function Opacity({ value, computed, disabled }: { value: string | null; computed: string; disabled?: boolean }) {
  const n = value !== null && /^\d+$/.test(value) ? Number(value) : Math.round((parseFloat(computed) || 1) * 100);
  return (
    <div className="flex items-center gap-2">
      <Slider aria-label="Opacity" min={0} max={100} step={5} value={[n]} onValueChange={([v]) => setProp("opacity", v === 100 && value === null ? null : String(v))} disabled={disabled} />
      <span className="w-9 shrink-0 text-right text-2xs tabular-nums text-muted-foreground">{n}%</span>
    </div>
  );
}

function Footer({ d }: { d: DesignView }) {
  const waiting = d.wanted.length > 0;
  // Why the code can't take it, said once there is a change it couldn't take.
  const why = d.lastError ?? (waiting ? d.classLock : null);
  const status = d.status === "finding"
    ? <span className="flex items-center gap-1.5"><Spinner className="size-3" />Finding it in the code</span>
    : d.held ? "Saves when the agent is done"
    : waiting ? `${d.wanted.length === 1 ? "1 change isn't" : `${d.wanted.length} changes aren't`} in the code yet`
    : d.saving ? <span className="flex items-center gap-1.5"><Spinner className="size-3" />Saving</span>
    : d.file ? <span className="flex min-w-0 items-center gap-1.5"><Check className="size-3 shrink-0 text-ok" /><span className="truncate font-mono text-2xs">{d.file}</span></span>
    : null;
  return (
    <div className="border-t">
      {why && <p className="mx-3 mt-2 rounded-md bg-warn/10 px-2 py-1.5 text-2xs text-warn-text">{WHY[why]}</p>}
      <div className="flex min-h-11 items-center gap-2 px-3 py-2 text-2xs text-muted-foreground">
        <span className="flex min-w-0 flex-1 items-center" aria-live="polite">{status}</span>
        <Button variant={waiting ? "default" : "ghost"} size="sm" className="h-7 shrink-0 gap-1.5 px-2 text-xs" onClick={askTheAgent}>
          <MessageSquare className="size-3.5" />
          {waiting ? "Send to agent" : "Ask the agent"}
        </Button>
      </div>
    </div>
  );
}
