// What iOS draws over an app at Tablet or Phone size: the status bar (time, signal, Wi-Fi,
// battery), the Dynamic Island on a phone, and the home indicator at the bottom. In the device's
// own CSS px, centred and scaled like the screen (deviceStyle), so it sits where iOS puts it.
// Over the app it takes the inverse of the page under it, as iOS picks light or dark for the
// page; over the idle scene it is the theme's ink. The island is black either way. No pointer events.
import { BatteryFull, Signal, Wifi } from "lucide-react";
import { cn } from "@/ui/utils";
import { deviceStyle, type Device } from "@/ui/previewDevice";
import { DEVICE_RADIUS } from "./DeviceChrome";

type Fit = { width: number; height: number; scale: number; bezel: number };

export function IosChrome({ device, rotated, fit, over }: { device: Exclude<Device, "desktop">; rotated: boolean; fit: Fit; over: "app" | "scene" }) {
  const phone = device === "phone";
  const screen = { ...deviceStyle(fit), borderRadius: DEVICE_RADIUS[device] - fit.bezel };
  // A phone on its side hides the status bar, as iOS does.
  const bar = !(phone && rotated);
  return (
    <>
      <div
        aria-hidden
        style={screen}
        className={cn("pointer-events-none absolute z-10 origin-center select-none", over === "app" ? "text-white mix-blend-difference" : "text-foreground")}
      >
        {bar && (
          <div className={cn("absolute inset-x-0 top-0 flex items-center font-semibold tabular-nums", phone ? "h-[54px] text-heading" : "h-6 px-5 text-ui")}>
            <span className={cn(phone && "flex flex-1 justify-center pl-4")}>9:41</span>
            {phone && <span className="w-[126px]" />}
            <span className={cn("flex items-center gap-1.5", phone ? "flex-1 justify-center pr-4" : "ml-auto")}>
              <Signal className="size-4" strokeWidth={2.75} />
              <Wifi className="size-4" strokeWidth={2.75} />
              <BatteryFull className="size-6" strokeWidth={1.75} />
            </span>
          </div>
        )}
        <span className={cn("absolute bottom-2 left-1/2 h-[5px] -translate-x-1/2 rounded-full bg-current", phone ? (rotated ? "w-[210px]" : "w-[134px]") : "w-[240px]")} />
      </div>
      {phone && (
        <div aria-hidden style={screen} className="pointer-events-none absolute z-10 origin-center">
          <span className={cn("absolute rounded-full bg-black", rotated ? "top-1/2 left-[11px] h-[126px] w-[37px] -translate-y-1/2" : "top-[11px] left-1/2 h-[37px] w-[126px] -translate-x-1/2")} />
        </div>
      )}
    </>
  );
}
