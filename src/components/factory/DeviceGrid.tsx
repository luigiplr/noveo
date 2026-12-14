// A faint grid on the pane around the device at Tablet or Phone size, like a design canvas.
// It is cut out where the device is (its outer box, from the same fit as DeviceChrome), so it
// never shows through the screen. The grid is Magic UI's GridPattern, dashed.
import { GridPattern } from "@/components/ui/grid-pattern";

type Fit = { width: number; height: number; scale: number; bezel: number };

export function DeviceGrid({ fit }: { fit: Fit }) {
  const w = (fit.width + 2 * fit.bezel) * fit.scale, h = (Math.round(fit.height) + 2 * fit.bezel) * fit.scale;
  const mask = {
    maskImage: "linear-gradient(#000 0 0), linear-gradient(#000 0 0)",
    maskSize: `100% 100%, ${w}px ${h}px`,
    maskPosition: "center",
    maskRepeat: "no-repeat",
    maskComposite: "exclude",
    WebkitMaskComposite: "xor",
  } as const;
  return (
    <div aria-hidden style={mask} className="pointer-events-none absolute inset-0 z-20 opacity-60 animate-in fade-in duration-700">
      <GridPattern width={28} height={28} strokeDasharray="4 2" />
    </div>
  );
}
