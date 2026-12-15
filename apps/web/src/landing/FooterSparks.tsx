"use client";
// The footer's hover sparks: when a link in the footer is hovered or focused, a few tiny dots
// (and the odd four-point star) drift up from it and fade within a second. One delegated listener
// on the footer, a layer of absolutely positioned spans animated with the Web Animations API, each
// removed when its animation ends. A link sparks at most once per COOLDOWN and the layer holds at
// most MAX_LIVE, so sweeping across the links can't pile up nodes. Reduced motion gets none.
// No library: this is a dozen spans and one keyframe each.
import { useEffect, useRef } from "react";

const PER_BURST = 5;
const MAX_LIVE = 24;
const COOLDOWN = 700;
/** The footer's own tones: muted ink, ink and the accent, by CSS variable. */
const TONES = ["var(--l-muted)", "var(--l-ink)", "var(--l-accent)", "var(--l-muted)"];

export function FooterSparks() {
  const layer = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const box = layer.current;
    const foot = box?.parentElement;
    if (!box || !foot || typeof box.animate !== "function") return;
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    const last = new WeakMap<Element, number>();

    const burst = (link: HTMLAnchorElement) => {
      const now = performance.now();
      if (still.matches || now - (last.get(link) ?? -Infinity) < COOLDOWN) return;
      last.set(link, now);
      const room = MAX_LIVE - box.childElementCount;
      if (room <= 0) return;
      const fb = foot.getBoundingClientRect();
      // The link's text box, not its padding: the nav links carry tall tap targets.
      const lb = rangeRect(link) ?? link.getBoundingClientRect();
      for (let i = 0; i < Math.min(PER_BURST, room); i++) {
        const star = Math.random() < 0.2;
        const size = star ? 6 + Math.random() * 2 : 2.5 + Math.random() * 1.5;
        const s = document.createElement("span");
        s.className = star ? "d-spark star" : "d-spark";
        s.style.cssText = `left:${lb.left - fb.left + Math.random() * lb.width - size / 2}px;top:${lb.top - fb.top + lb.height * 0.3 - size / 2}px;width:${size}px;height:${size}px;color:${TONES[i % TONES.length]}`;
        box.append(s);
        const rise = 12 + Math.random() * 12, sway = (Math.random() - 0.5) * 14;
        const a = s.animate(
          [
            { transform: "translate(0, 0) scale(.4)", opacity: 0 },
            { transform: `translate(${sway * 0.3}px, ${-rise * 0.3}px) scale(1)`, opacity: 0.9, offset: 0.25 },
            { transform: `translate(${sway}px, ${-rise}px) scale(.5)`, opacity: 0 },
          ],
          { duration: 650 + Math.random() * 350, delay: i * 40, easing: "cubic-bezier(.2,.7,.3,1)", fill: "backwards" },
        );
        a.onfinish = a.oncancel = () => s.remove();
      }
    };

    const onEnter = (e: Event) => {
      const link = e.target instanceof Element ? e.target.closest("a") : null;
      if (link && foot.contains(link)) burst(link);
    };
    foot.addEventListener("pointerover", onEnter);
    foot.addEventListener("focusin", onEnter);
    return () => {
      foot.removeEventListener("pointerover", onEnter);
      foot.removeEventListener("focusin", onEnter);
      box.replaceChildren();
    };
  }, []);
  return <span ref={layer} className="d-sparks" aria-hidden="true" />;
}

function rangeRect(el: Element): DOMRect | null {
  const r = document.createRange();
  r.selectNodeContents(el);
  const b = r.getBoundingClientRect();
  return b.width ? b : null;
}
