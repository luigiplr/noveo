// Streamed text, gathered and applied once per frame. A model streams many small deltas a
// second; applying each one maps the whole chat and re-renders it, which grows with the
// reply's length. The timer covers a hidden tab, where animation frames don't run.

export type FrameBuffer = { add(delta: string): void; flush(): void };

export function frameBuffer(apply: (text: string) => void): FrameBuffer {
  let pending = "";
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    if (frame) cancelAnimationFrame(frame);
    if (timer !== undefined) clearTimeout(timer);
    frame = 0;
    timer = undefined;
    if (!pending) return;
    const text = pending;
    pending = "";
    apply(text);
  };
  return {
    add(delta) {
      pending += delta;
      if (timer !== undefined) return;
      if (typeof requestAnimationFrame === "function") frame = requestAnimationFrame(flush);
      timer = setTimeout(flush, 100);
    },
    flush,
  };
}
