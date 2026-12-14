// The hardware drawn around the preview at Tablet or Phone size: a dark bezel with rounded
// corners, the side buttons, and a camera. It has the iframe's own centre and scale (deviceStyle
// with the bezel as padding), so the screen lines up with the page without wrapping the iframe,
// which would reload it. The bezel is a border, so the screen is see-through: behind the iframe
// it frames the app, and over the idle scene (IdleFrame) it frames the examples. No pointer events.
import { cn } from "@/ui/utils";
import { deviceStyle, type Device } from "@/ui/previewDevice";

/** Outer corner radius of each device, in its CSS px; the screen's is this less the bezel. */
export const DEVICE_RADIUS: Record<Exclude<Device, "desktop">, number> = { tablet: 34, phone: 54 };

type Fit = { width: number; height: number; scale: number; bezel: number };

export function DeviceChrome({ device, rotated, fit, shown }: { device: Exclude<Device, "desktop">; rotated: boolean; fit: Fit; shown: boolean }) {
  const phone = device === "phone";
  // Buttons on the long sides upright, on the top and bottom turned.
  const EDGE = { start: rotated ? "-top-[3px] h-[3px]" : "-left-[3px] w-[3px]", end: rotated ? "-bottom-[3px] h-[3px]" : "-right-[3px] w-[3px]" };
  const side = (edge: keyof typeof EDGE, along: string) => cn("absolute rounded-full bg-primary dark:bg-black dark:ring-1 dark:ring-border", EDGE[edge], along);
  return (
    <div
      aria-hidden
      style={{ ...deviceStyle(fit, fit.bezel), borderRadius: DEVICE_RADIUS[device], borderWidth: fit.bezel }}
      className={cn(
        "pointer-events-none absolute origin-center border-primary shadow-xl ring-1 ring-black/5 transition-opacity duration-300 dark:border-black dark:ring-border",
        shown ? "opacity-100" : "opacity-0",
      )}
    >
      <div className="absolute" style={{ inset: -fit.bezel }}>
      {phone ? (
        <>
          <span className={side("start", rotated ? "left-[22%] w-6" : "top-[16%] h-6")} />
          <span className={side("start", rotated ? "left-[30%] w-11" : "top-[23%] h-11")} />
          <span className={side("start", rotated ? "left-[39%] w-11" : "top-[31%] h-11")} />
          <span className={side("end", rotated ? "right-[26%] w-16" : "top-[25%] h-16")} />
          {/* The speaker slit in the top bezel (the left one, turned). */}
          <span className={cn("absolute rounded-full bg-muted-foreground/30", rotated ? "top-1/2 left-1 h-12 w-1 -translate-y-1/2" : "top-1 left-1/2 h-1 w-12 -translate-x-1/2")} />
        </>
      ) : (
        <>
          <span className={side("end", rotated ? "right-[8%] w-10" : "top-[8%] h-10")} />
          <span className={side("start", rotated ? "left-[8%] w-14" : "top-[10%] h-14")} />
          {/* The front camera, centred in the top bezel (the left one, turned). */}
          <span className={cn("absolute size-1.5 rounded-full bg-muted-foreground/40", rotated ? "top-1/2 left-[5px] -translate-y-1/2" : "top-[5px] left-1/2 -translate-x-1/2")} />
        </>
      )}
      </div>
    </div>
  );
}
