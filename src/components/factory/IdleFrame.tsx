// Nothing built yet: a browser frame where the app will show. The pane scene morphs through kinds
// of app inside it (paneField's idle cycle), and the frame's address bar names the one forming,
// marked as an example, with a line that fills until the next. At Tablet or Phone size it is
// the device itself (DeviceChrome) with the examples on its screen, where the app will show.
import { useEffect, useRef } from "react";
import { Sparkle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useIdleExample } from "./idleExample";
import { UIS } from "./paneShapes";
import { DEVICE_RADIUS, DeviceChrome } from "./DeviceChrome";
import { deviceStyle, type Device } from "@/ui/previewDevice";

export type IdleDevice = { device: Exclude<Device, "desktop">; rotated: boolean; fit: { width: number; height: number; scale: number; bezel: number } };

export function IdleFrame({ title, note, device }: { title: string; note: string; device?: IdleDevice | null }) {
  if (device) return <IdleScreen title={title} note={note} {...device} />;
  return (
    <div className="flex size-full flex-col items-center justify-center px-6 py-10 [container-type:size]">
      <div className="max-w-full overflow-hidden rounded-xl border">
        <div className="flex h-9 items-center gap-3 border-b bg-surface px-3">
          <span className="hidden gap-1.5 @[22rem]:flex" aria-hidden>
            <span className="size-2 rounded-full bg-border" />
            <span className="size-2 rounded-full bg-border" />
            <span className="size-2 rounded-full bg-border" />
          </span>
          <ExampleBar />
        </div>
        <div className="p-6">
          <div data-scene-box style={{ width: "min(480px, 100cqw - 112px, (100cqh - 250px) / 0.62)", aspectRatio: "1 / 0.62" }} />
        </div>
      </div>
      {/* "tight": close holes in the points, so the field still reaches the frame. */}
      <h2 data-void-text="tight" className="mt-6 text-heading font-medium tracking-tight">{title}</h2>
      <p data-void-text="tight" className="mt-1.5 text-ui text-muted-foreground">{note}</p>
    </div>
  );
}

/** The examples on the device's screen: the bar at the top, the app forming, the words at the bottom. */
function IdleScreen({ title, note, device, rotated, fit }: { title: string; note: string } & IdleDevice) {
  return (
    <>
      <DeviceChrome device={device} rotated={rotated} fit={fit} shown />
      <div
        className="absolute flex origin-center flex-col items-center overflow-hidden px-4 pt-10 pb-8 text-center [container-type:size]"
        style={{ ...deviceStyle(fit), borderRadius: DEVICE_RADIUS[device] - fit.bezel }}
      >
        <div className="flex h-7 w-full items-center"><ExampleBar /></div>
        <div className="grid w-full flex-1 place-items-center">
          <div data-scene-box style={{ width: "min(100cqw - 32px, (100cqh - 220px) / 0.62)", aspectRatio: "1 / 0.62" }} />
        </div>
        <h2 data-void-text="tight" className="text-heading font-medium tracking-tight text-balance">{title}</h2>
        <p data-void-text="tight" className="mt-1.5 text-ui text-muted-foreground text-balance">{note}</p>
      </div>
    </>
  );
}

/** The address bar's insides: the example forming, its number, and a line that fills until the next. */
function ExampleBar() {
  const { ui, seconds, at } = useIdleExample();
  const bar = useRef<HTMLSpanElement>(null);
  // Restarted with each app; nothing when the scene holds still (reduced motion, no WebGL).
  useEffect(() => {
    const el = bar.current;
    if (!el || !seconds) return;
    const a = el.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: seconds * 1000, easing: "linear", fill: "forwards" });
    return () => a.cancel();
  }, [at, seconds]);
  return (
    <div className="relative flex h-6 min-w-0 flex-1 items-center gap-2 overflow-hidden rounded-md border bg-background pr-2 pl-1">
      <Badge variant="agent" className="rounded-sm"><Sparkle />Example</Badge>
      <span key={ui} className="truncate text-xs text-foreground animate-in fade-in slide-in-from-bottom-1 duration-300 motion-reduce:animate-none" aria-live="polite">
        {UIS[ui].name}
      </span>
      <span className="ml-auto shrink-0 text-2xs text-muted-foreground tabular-nums">{ui + 1} / {UIS.length}</span>
      <span ref={bar} className="absolute inset-x-0 bottom-0 h-px origin-left scale-x-0 bg-agent/60" aria-hidden />
    </div>
  );
}
