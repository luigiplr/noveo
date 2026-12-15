// The elements others in a shared session have picked to edit, outlined over the preview in
// their colour with their name, so two people don't change the same thing without knowing.
// Each pick comes from its owner's presence (src/ui/inspect.ts sharePick) as a selector.
import { useEffect, useReducer } from "react";
import { previewFrame, useFactory } from "@/ui/factory";
import { frameScale } from "@/ui/previewDevice";
import { useCollab } from "@/collab/session";
import { routeOf } from "@/comments/anchor";
import { watchLayout } from "@/comments/frame";

export function RemotePicks({ hidden }: { hidden?: boolean }) {
  const live = useCollab((s) => s.phase === "live");
  const peers = useCollab((s) => s.peers);
  const loaded = useFactory((s) => s.frame.loaded);
  const [, relayout] = useReducer((n: number) => n + 1, 0);
  const picks = live && !hidden ? peers.filter((p) => !p.self && p.pick && p.tab === "preview") : [];
  const any = picks.length > 0;

  useEffect(() => {
    const f = any && loaded ? previewFrame() : null;
    if (!f) return;
    return watchLayout(f.iframe, f.pane, relayout);
  }, [any, loaded]);

  const f = any && loaded ? previewFrame() : null;
  if (!f) return null;
  let doc: Document | null = null;
  try { doc = f.iframe.contentDocument; } catch { doc = null; }
  const win = f.iframe.contentWindow;
  if (!doc || !win) return null;
  let route = "/";
  try { route = routeOf(win.location.pathname); } catch {}
  const fr = f.iframe.getBoundingClientRect(), pr = f.pane.getBoundingClientRect(), s = frameScale(f.iframe);
  const left = fr.left - pr.left + f.iframe.clientLeft * s, top = fr.top - pr.top + f.iframe.clientTop * s;

  return (
    <>
      {picks.filter((p) => p.pick!.route === route).map((p) => {
        let el: Element | null = null;
        try { el = doc.querySelector(p.pick!.selector); } catch { el = null; }
        const r = el?.getBoundingClientRect();
        if (!r || (!r.width && !r.height)) return null;
        const y = top + r.top * s;
        return (
          <div
            key={p.id}
            aria-hidden
            className="pointer-events-none absolute z-[29] rounded-[3px]"
            style={{ left: left + r.left * s, top: y, width: r.width * s, height: r.height * s, outline: `2px solid ${p.color}`, background: `color-mix(in oklab, ${p.color} 10%, transparent)` }}
          >
            <span
              className="absolute max-w-[18rem] truncate rounded px-1.5 text-2xs leading-[18px] font-medium text-black/80"
              style={{ background: p.color, ...(y < 22 ? { top: 2, right: 2 } : { bottom: "100%", left: -2, marginBottom: 3 }) }}
            >
              {p.name} · editing
            </span>
          </div>
        );
      })}
    </>
  );
}
