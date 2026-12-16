// The preview in a shared session: everyone's pointer over it, drawn like the agent's cursor in
// their colour with their name, and "Follow <name>" in the preview's toolbar. Pointers are kept
// as fractions of the preview's viewport, so they land on the same spot at any pane size.
import { useEffect, useReducer } from "react";
import { previewFrame, useFactory } from "@/ui/factory";
import { followPeer, present, useCollab } from "@/collab/session";
import { cn } from "@/ui/utils";
import { Avatar } from "./People";

/** Sends your pointer over the preview (20 times a second at most) and draws everyone else's. */
export function RemotePointers() {
  const live = useCollab((s) => s.phase === "live");
  const peers = useCollab((s) => s.peers);
  const route = useFactory((s) => s.route);
  const [, redraw] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    if (!live) return;
    const f = previewFrame();
    if (!f) return;
    let last = 0;
    let win: Window | null = null;
    const move = (e: PointerEvent) => {
      const now = performance.now();
      if (now - last < 50) return;
      last = now;
      const w = e.view ?? win;
      if (!w) return;
      present("pointer", { x: +(e.clientX / w.innerWidth).toFixed(4), y: +(e.clientY / w.innerHeight).toFixed(4) });
    };
    const out = () => present("pointer", null);
    const attach = () => {
      try {
        win = f.iframe.contentWindow;
        win?.addEventListener("pointermove", move, { passive: true });
        win?.document.documentElement.addEventListener("pointerleave", out);
      } catch { win = null; }
    };
    attach();
    f.iframe.addEventListener("load", attach);
    const ro = new ResizeObserver(redraw);
    ro.observe(f.pane);
    return () => {
      f.iframe.removeEventListener("load", attach);
      ro.disconnect();
      try { win?.removeEventListener("pointermove", move); win?.document.documentElement.removeEventListener("pointerleave", out); } catch {}
      present("pointer", null);
    };
  }, [live]);

  const f = live ? previewFrame() : null;
  if (!f) return null;
  const fr = f.iframe.getBoundingClientRect(), pr = f.pane.getBoundingClientRect();
  return (
    <>
      {peers.filter((p) => !p.self && p.pointer && p.tab === "preview" && p.route === route).map((p) => (
        <div
          key={p.id}
          className="pointer-events-none absolute top-0 left-0 z-30 flex items-start gap-0.5 transition-transform duration-100 ease-out motion-reduce:transition-none"
          style={{ transform: `translate(${fr.left - pr.left + p.pointer!.x * fr.width}px, ${fr.top - pr.top + p.pointer!.y * fr.height}px)`, filter: "drop-shadow(0 2px 5px rgb(10 20 50 / .28))" }}
        >
          <svg width="22" height="22" viewBox="0 0 26 26" aria-hidden className="-mt-[3px] -ml-[3px]">
            <path d="M3 3 L22.5 10.6 Q14.6 14.6 10.6 22.5 Z" fill={p.color} stroke="#fff" strokeWidth="1.75" strokeLinejoin="round" />
          </svg>
          <span className="mt-4 rounded-full px-2 py-0.5 text-2xs font-semibold whitespace-nowrap text-black/80" style={{ background: p.color }}>{p.name}</span>
        </div>
      ))}
    </>
  );
}

/** "Follow Maya": your tab and route follow theirs until you stop or they leave. */
export function FollowButton() {
  const live = useCollab((s) => s.phase === "live");
  const following = useCollab((s) => s.following);
  const others = useCollab((s) => s.peers.filter((p) => !p.self).map((p) => `${p.id}`).join(","));
  const peers = useCollab((s) => s.peers);
  if (!live || !others) return null;
  const target = peers.find((p) => p.id === following) ?? peers.find((p) => !p.self && p.owner) ?? peers.find((p) => !p.self)!;
  const on = following === target.id;
  return (
    <button data-ph-mask
      type="button"
      onClick={() => followPeer(on ? null : target.id)}
      aria-pressed={on}
      className={cn("mr-1 flex h-[26px] items-center gap-1.5 rounded-full border px-2.5 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50", on ? "text-foreground" : "text-muted-foreground hover:text-foreground")}
      style={{ borderColor: `color-mix(in oklch, ${target.color} ${on ? 70 : 35}%, transparent)`, ...(on ? { background: `color-mix(in oklch, ${target.color} 12%, transparent)` } : {}) }}
    >
      <Avatar name={target.name} color={target.color} size={14} className="shadow-none" />
      {on ? `Following ${target.name}` : `Follow ${target.name}`}
    </button>
  );
}
