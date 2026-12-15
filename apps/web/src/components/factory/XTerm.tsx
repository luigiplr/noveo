import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import "@xterm/xterm/css/xterm.css";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import ArrowDown from "lucide-react/icons/arrow-down";
import { Button } from "@/components/ui/button";
import { useTheme, useXtermTheme } from "@/ui/theme";
import { cn } from "@/ui/utils";
import { watchLayout } from "@/ui/popout";

/**
 * An xterm.js terminal that fills its box and follows the theme. `onReady` runs once.
 * Scrolling: the wheel and trackpad move through the scrollback, and output keeps the view where
 * the person left it (xterm stops following while they read back). Latest, shown then, goes back
 * to the bottom, as does typing. A full-screen program (the alternate screen) has no scrollback:
 * xterm sends it the wheel, as mouse events or arrow keys.
 * `trueColors` leaves a program's colours as it drew them; otherwise faint ones are lifted to
 * readable contrast (right for our own output, wrong for a CLI with a theme of its own).
 */
export function XTerm({ onReady, onResize, className, trueColors = false }: { onReady: (t: Terminal) => void | (() => void); onResize?: (t: Terminal) => void; className?: string; trueColors?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const ready = useRef(onReady);
  const resized = useEffectEvent((t: Terminal) => onResize?.(t));
  const { resolved } = useTheme();
  const mode = useRef(resolved);
  const lift = useRef(!trueColors);
  const [readingBack, setReadingBack] = useState(false);

  useEffect(() => {
    const el = host.current!;
    const term = new Terminal({
      fontFamily: '"Geist Mono Variable", ui-monospace, SFMono-Regular, Menlo, monospace',
      fontSize: 12.5,
      lineHeight: 1.25,
      cursorBlink: true,
      allowProposedApi: true,
      scrollback: 5000,
      macOptionIsMeta: true,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    termRef.current = term;
    answerColorQueries(term, () => mode.current);
    let cleanup: void | (() => void);
    let disposed = false;
    let opened = false;
    // Open once the box is visible and sized (a hidden pane has none). Starting the program
    // doesn't wait for Geist Mono: the font can load beside it, then the terminal fits again.
    const fonts = document.fonts.load('12.5px "Geist Mono Variable"').catch(() => {});
    const tryOpen = () => {
      if (opened || disposed || el.clientWidth < 40 || el.clientHeight < 60) return;
      opened = true;
      term.open(el);
      drawWithGpu(term);
      // Scrolled up from the newest output: Latest shows until the view is at the bottom again.
      const follow = () => { const b = term.buffer.active; setReadingBack(b.viewportY < b.baseY); };
      term.onScroll(follow);
      term.buffer.onBufferChange(follow);
      try { fit.fit(); } catch {}
      cleanup = ready.current(term);
      void fonts.then(() => { if (!disposed) try { fit.fit(); } catch {} });
    };
    let termWindow: Window | null = el.ownerDocument.defaultView;
    // watchLayout: a ResizeObserver in whichever window the pane is in (it can pop out).
    const stop = watchLayout(el, () => {
      if (!opened) return tryOpen();
      if (!term.element || el.clientWidth < 40 || el.clientHeight < 60) return;
      // Moved to another window: open() again only points xterm at that window.
      if (term.element.ownerDocument.defaultView !== termWindow) { termWindow = term.element.ownerDocument.defaultView; term.open(el); }
      const { cols, rows } = term;
      try { fit.fit(); } catch {}
      if (term.cols !== cols || term.rows !== rows) resized(term);
    });
    tryOpen();
    return () => {
      disposed = true;
      stop();
      cleanup?.();
      term.dispose();
    };
  }, []);

  useXtermTheme(useCallback((theme, dark) => {
    const t = termRef.current;
    if (!t) return;
    t.options.theme = theme;
    // Unless trueColors, any colour a program picks (truecolor included) is lifted to readable contrast.
    t.options.minimumContrastRatio = lift.current ? (dark ? 3 : 4.5) : 1;
  }, []));

  // Tell a program that asked (mode 2031, as fx does) that the colour scheme changed.
  useEffect(() => {
    if (mode.current === resolved) return;
    mode.current = resolved;
    // oxlint-disable-next-line typescript/no-unnecessary-type-assertion -- it adds a property
    const t = termRef.current as (Terminal & { __scheme2031?: boolean }) | null;
    if (t?.__scheme2031) t.input(`\x1b[?997;${resolved === "dark" ? 1 : 2}n`, false);
  }, [resolved]);

  return (
    <div className="relative h-full w-full">
      <div ref={host} className={cn("xterm-host h-full w-full overflow-hidden", className)} />
      {readingBack && (
        <Button
          size="xs"
          variant="outline"
          className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full bg-background/95 text-muted-foreground shadow-sm backdrop-blur hover:text-foreground"
          onClick={() => { termRef.current?.scrollToBottom(); termRef.current?.focus(); }}
        >
          <ArrowDown /> Latest
        </Button>
      )}
    </div>
  );
}

/**
 * Draws with WebGL: full redraws (a CLI's UI repainting on each key) cost far less than the DOM
 * renderer's, and box and block characters join up. A lost context (the browser keeps only so
 * many) drops back to the DOM renderer.
 */
function drawWithGpu(term: Terminal) {
  try {
    const gl = new WebglAddon();
    gl.onContextLoss(() => gl.dispose());
    term.loadAddon(gl);
  } catch {} // no WebGL2: the DOM renderer stays
}

/** Any CSS colour as an X11 "rgb:rrrr/gggg/bbbb" (drawn on a canvas, so oklch works too). */
function hex4(css: string) {
  const c = document.createElement("canvas").getContext("2d")!;
  c.fillStyle = css.trim() || "#000";
  c.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0] = c.getImageData(0, 0, 1, 1).data;
  const h = (n: number) => n.toString(16).padStart(2, "0").repeat(2);
  return `rgb:${h(r)}/${h(g)}/${h(b)}`;
}

/**
 * Answers the colour queries a program sends to learn whether the terminal is light or dark:
 * OSC 10/11 (foreground/background) and CSI ? 996 n (colour scheme), and keeps track of
 * mode 2031 (colour scheme updates), which the theme effect above reports to.
 */
function answerColorQueries(term: Terminal, scheme: () => "light" | "dark") {
  const css = () => getComputedStyle(document.documentElement);
  const reply = (s: string) => term.input(s, false);
  term.parser.registerOscHandler(10, (d) => (d === "?" ? (reply(`\x1b]10;${hex4(css().getPropertyValue("--foreground"))}\x1b\\`), true) : false));
  term.parser.registerOscHandler(11, (d) => (d === "?" ? (reply(`\x1b]11;${hex4(css().getPropertyValue("--term-bg"))}\x1b\\`), true) : false));
  term.parser.registerCsiHandler({ prefix: "?", final: "n" }, (params) => {
    if (params[0] !== 996) return false;
    reply(`\x1b[?997;${scheme() === "dark" ? 1 : 2}n`);
    return true;
  });
  const t = term as Terminal & { __scheme2031?: boolean };
  term.parser.registerCsiHandler({ prefix: "?", final: "h" }, (params) => { if (params.includes(2031)) t.__scheme2031 = true; return false; });
  term.parser.registerCsiHandler({ prefix: "?", final: "l" }, (params) => { if (params.includes(2031)) t.__scheme2031 = false; return false; });
}
