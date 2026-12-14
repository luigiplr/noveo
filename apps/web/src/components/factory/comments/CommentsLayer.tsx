// Comments over the preview: each open thread's pin on its element, the outline under the
// pointer in comment mode, and the popover with the thread or a new pin's composer. Outside
// comment mode the pins are small and let every click through to the app.
//
// A pin is kept by its element (a CSS selector, its tag and text) and a spot inside it, and is
// placed again whenever the page scrolls, resizes or changes (src/comments/frame.ts watchLayout).
// A pin whose element can't be found is detached: listed, not floating.
import { useEffect, useReducer, useRef, useState } from "react";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { getState as factoryState, previewFrame, reload, useFactory } from "@/ui/factory";
import { frameScale } from "@/ui/previewDevice";
import { isPicking, onPickChange } from "@/ui/selection";
import { wantSourceMaps } from "@/instant";
import { cn } from "@/ui/utils";
import { findElement, normText, offsetIn, placePin, routeOf, selectorOf, type FrameBox } from "@/comments/anchor";
import { numbers, type Anchor, type Thread } from "@/comments/model";
import {
  cancelDraft, getComments, openThread, patchAnchor, refineDraft, setMode, startComments, startDraft, toggleMode, useComments,
} from "@/comments/store";
import { watchStaleMarks } from "@/comments/agent";
import { bindMode, bindShortcut, watchLayout } from "@/comments/frame";
import { setPlacement } from "@/comments/placement";
import { PinBubble } from "./bits";
import { DraftCard, ThreadCard } from "./Thread";

const pageSource = () => import("@/comments/pageSource");

type Frame = { pane: HTMLElement; iframe: HTMLIFrameElement };

function frameBox(f: Frame): FrameBox | null {
  const win = f.iframe.contentWindow;
  if (!win) return null;
  const fr = f.iframe.getBoundingClientRect(), pr = f.pane.getBoundingClientRect(), s = frameScale(f.iframe);
  return { left: fr.left - pr.left + f.iframe.clientLeft * s, top: fr.top - pr.top + f.iframe.clientTop * s, scale: s, width: win.innerWidth, height: win.innerHeight };
}

function pageRoute(f: Frame): string | null {
  try { return routeOf(f.iframe.contentWindow?.location.pathname ?? ""); } catch { return null; }
}

/** Where the popover opens when its pin isn't on screen: near the top of the page. */
const fallbackPoint = (box: FrameBox) => ({ x: box.left + (box.width * box.scale) / 2, y: box.top + 12 });

export function CommentsLayer({ hidden }: { hidden?: boolean }) {
  useEffect(() => { startComments(); watchStaleMarks(); }, []);
  const threads = useComments((s) => s.threads);
  const mode = useComments((s) => s.mode);
  const open = useComments((s) => s.open);
  const draft = useComments((s) => s.draft);
  const loaded = useFactory((s) => s.frame.loaded);
  const viewing = useFactory((s) => s.viewing);
  const off = !!hidden || viewing !== null;
  const [, relayout] = useReducer((n: number) => n + 1, 0);
  const [hover, setHover] = useState<Element | null>(null);
  /** Each thread's element, while it stays in the page. */
  const els = useRef(new Map<string, Element>());
  /** The newest pin's source lookup, which may finish after its note is posted. */
  const pendingSrc = useRef<{ anchor: Anchor; id?: string; src?: Partial<Anchor> } | null>(null);
  const closedAt = useRef(0);
  const posted = (id: string) => {
    const p = pendingSrc.current;
    if (!p) return;
    p.id = id;
    // Already in the anchor when it came before the post; else it is added when it comes.
    const th = getComments().threads.find((t) => t.id === id);
    if (p.src && th && !th.anchor.file && !th.anchor.component) patchAnchor(id, p.src);
  };

  // C toggles comment mode while the preview has focus.
  useEffect(() => {
    const f = loaded ? previewFrame() : null;
    if (!f) return;
    return bindShortcut(f.iframe, f.pane, () => { if (!off) toggleMode(); });
  }, [loaded, off]);

  // Comment mode and the element picker are one or the other.
  useEffect(() => onPickChange(() => { if (isPicking()) setMode(false); }), []);
  useEffect(() => {
    if (!mode) return;
    if (isPicking()) void import("@/ui/inspect").then((m) => m.stopPicking());
    // The in-tab build has no source map until something reads one: rebuild it with one.
    if (wantSourceMaps() && factoryState().lane === "instant") reload();
  }, [mode]);
  useEffect(() => { if (off) setMode(false); }, [off]);

  // In comment mode, clicks in the page place pins.
  useEffect(() => {
    const f = mode && loaded ? previewFrame() : null;
    if (!f) return;
    return bindMode(f.iframe, {
      hover: setHover,
      exit: () => setMode(false),
      place(el, x, y) {
        // A click that closed the open thread or composer (the popover shuts as the page takes focus) only closes it.
        if (performance.now() - closedAt.current < 400) return;
        const route = pageRoute(f) ?? "/";
        const anchor: Anchor = { route, selector: selectorOf(el), tag: el.tagName.toLowerCase(), text: normText(el.textContent), ...offsetIn(el.getBoundingClientRect(), x, y) };
        startDraft(anchor);
        setHover(null);
        // Its source is read while the note is typed; a note posted first gets it after.
        const pending: { anchor: Anchor; id?: string; src?: Partial<Anchor> } = { anchor };
        pendingSrc.current = pending;
        void pageSource().then((m) => m.sourceOfElement(el)).then((src) => {
          if (!Object.keys(src).length) return;
          pending.src = src;
          if (getComments().draft?.anchor === anchor) refineDraft(src);
          else if (pending.id) patchAnchor(pending.id, src);
        }).catch(() => {});
      },
    });
  }, [mode, loaded]);

  // Pins follow the page while there is something to show.
  const watching = loaded && !off && (mode || threads.some((t) => t.status === "open") || !!open);
  useEffect(() => {
    const f = watching ? previewFrame() : null;
    if (!f) return;
    return watchLayout(f.iframe, f.pane, relayout);
  }, [watching]);

  const f = loaded ? previewFrame() : null;
  const box = f ? frameBox(f) : null;
  const route = f ? pageRoute(f) : null;
  let doc: Document | null = null;
  try { doc = f?.iframe.contentDocument ?? null; } catch {}

  // Each thread on this page, found and placed.
  const placed: { thread: Thread; x: number; y: number; inView: boolean }[] = [];
  const detached = new Set<string>();
  if (box && doc && route !== null) {
    for (const t of threads) {
      if (t.anchor.route !== route) continue;
      // Placing pins reads the live page on each render (relayout), so this cache is a ref on purpose.
      // oxlint-disable-next-line react/refs -- a cache of found elements, see above
      let el = els.current.get(t.id) ?? null;
      if (!el || !el.isConnected || el.ownerDocument !== doc) {
        el = findElement(doc, t.anchor) as unknown as Element | null;
        // oxlint-disable-next-line react/refs -- a cache of found elements, see above
        if (el) els.current.set(t.id, el); else els.current.delete(t.id);
      }
      if (!el) { detached.add(t.id); continue; }
      const p = placePin(box, el.getBoundingClientRect(), t.anchor.ox, t.anchor.oy);
      placed.push({ thread: t, ...p });
    }
  }
  useEffect(() => { setPlacement(route, detached); });

  const n = numbers(threads);
  const active = open ? threads.find((t) => t.id === open) ?? null : null;
  const activePin = active ? placed.find((p) => p.thread.id === active.id) : null;
  // The draft's own spot.
  let draftPoint: { x: number; y: number } | null = null;
  if (draft && box && doc && draft.anchor.route === route) {
    const el = findElement(doc, draft.anchor) as unknown as Element | null;
    if (el) { const p = placePin(box, el.getBoundingClientRect(), draft.anchor.ox, draft.anchor.oy); if (p.inView) draftPoint = p; }
  }
  const onPage = !!active && active.anchor.route === route;
  const point = draft ? draftPoint : activePin?.inView ? activePin : null;
  const anchorAt = point ?? (box ? fallbackPoint(box) : { x: 0, y: 0 });
  const popOpen = !off && ((!!draft && !!draftPoint) || (!!active && (onPage || !route)));

  // The hovered element's outline, in the pane's pixels.
  let outline: { left: number; top: number; width: number; height: number } | null = null;
  if (mode && hover && box && !draft && hover.isConnected) {
    const r = hover.getBoundingClientRect();
    outline = { left: box.left + r.left * box.scale, top: box.top + r.top * box.scale, width: r.width * box.scale, height: r.height * box.scale };
  }

  if (off || !box) return null;
  return (
    <div className="pointer-events-none absolute inset-0 z-[28] overflow-hidden" data-comments-layer>
      {outline && (
        <div
          aria-hidden
          className="absolute rounded-[3px] border-[1.5px] border-dashed border-foreground/45 bg-foreground/[.03]"
          style={{ left: outline.left - 2, top: outline.top - 2, width: outline.width + 4, height: outline.height + 4 }}
        />
      )}
      {placed.filter((p) => p.inView && (p.thread.status === "open" || p.thread.id === open)).map((p) => (
        <button
          key={p.thread.id}
          type="button"
          data-comment-pin
          tabIndex={mode ? 0 : -1}
          aria-label={`Comment ${n.get(p.thread.id)}`}
          onClick={() => openThread(open === p.thread.id ? null : p.thread.id)}
          className={cn("absolute -translate-y-full rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring/60", mode ? "pointer-events-auto cursor-pointer" : "pointer-events-none")}
          style={{ left: p.x, top: p.y }}
        >
          <PinBubble thread={p.thread} n={n.get(p.thread.id) ?? 0} quiet={!mode && open !== p.thread.id} active={open === p.thread.id} />
        </button>
      ))}
      {draftPoint && (
        <span aria-hidden className="absolute -translate-y-full" style={{ left: draftPoint.x, top: draftPoint.y }}>
          <span className="grid size-7 place-items-center rounded-full rounded-bl-[5px] border-2 border-background bg-foreground shadow-[0_2px_8px_rgb(10_20_50/.28)]">
            <span className="size-1.5 rounded-full bg-background" />
          </span>
        </span>
      )}
      <Popover open={popOpen} onOpenChange={(o) => { if (!o) { closedAt.current = performance.now(); cancelDraft(); openThread(null); } }}>
        <PopoverAnchor asChild>
          <span aria-hidden className="absolute size-0" style={{ left: anchorAt.x + (point ? 30 : 0), top: anchorAt.y - (point ? 28 : 0) }} />
        </PopoverAnchor>
        <PopoverContent
          side={point ? "right" : "bottom"}
          align={point ? "start" : "center"}
          sideOffset={8}
          collisionPadding={12}
          className="pointer-events-auto w-80 overflow-hidden p-0"
          onOpenAutoFocus={(e) => { if (!draft) e.preventDefault(); }}
          onInteractOutside={(e) => { if ((e.target as Element | null)?.closest?.("[data-comment-pin]")) e.preventDefault(); }}
        >
          {draft ? <DraftCard anchor={draft.anchor} onPosted={posted} /> : active ? <ThreadCard thread={active} detached={detached.has(active.id)} /> : null}
        </PopoverContent>
      </Popover>
    </div>
  );
}
