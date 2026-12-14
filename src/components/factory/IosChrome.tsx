// What iOS draws over an app at Tablet or Phone size: the status bar (time, signal, Wi-Fi,
// battery), the Dynamic Island on a phone, and the home indicator at the bottom. In the device's
// own CSS px, centred and scaled like the screen (deviceStyle), so it sits where iOS puts it.
// Over the app it takes the inverse of the page under it, as iOS picks light or dark for the
// page; over the idle scene it is the theme's ink. The island is black either way. No pointer events.
import { cn } from "@/ui/utils";
import { deviceStyle, type Device } from "@/ui/previewDevice";
import { DEVICE_RADIUS } from "./DeviceChrome";

type Fit = { width: number; height: number; scale: number; bezel: number };

// iOS's own status glyphs, drawn here: SF Symbols are licensed for Apple platforms only, and the
// icon sets we use (lucide) draw outlines, not the filled shapes iOS shows. In iOS's sizes, in px.
function Cellular() {
  return (
    <svg width="18" height="12" viewBox="0 0 18 12" fill="currentColor" aria-hidden>
      <rect x="0" y="7.5" width="3" height="4.5" rx="0.9" />
      <rect x="5" y="5" width="3" height="7" rx="0.9" />
      <rect x="10" y="2.5" width="3" height="9.5" rx="0.9" />
      <rect x="15" y="0" width="3" height="12" rx="0.9" />
    </svg>
  );
}

function WifiGlyph() {
  // Three bands of a fan from one point at the bottom: two arcs and the dot's wedge.
  const band = (r0: number, r1: number) => {
    const a = (40 * Math.PI) / 180, cx = 8, cy = 11.6;
    const p = (r: number, s: number) => `${(cx + s * r * Math.sin(a)).toFixed(2)} ${(cy - r * Math.cos(a)).toFixed(2)}`;
    return `M${p(r1, -1)}A${r1} ${r1} 0 0 1 ${p(r1, 1)}L${p(r0, 1)}A${r0} ${r0} 0 0 0 ${p(r0, -1)}Z`;
  };
  return (
    <svg width="16" height="12" viewBox="0 0 16 12" fill="currentColor" aria-hidden>
      <path d={band(8.6, 11.4)} />
      <path d={band(4.6, 7.2)} />
      <path d={band(0, 3.2)} />
    </svg>
  );
}

function Battery() {
  return (
    <svg width="27" height="13" viewBox="0 0 27 13" aria-hidden>
      <rect x="0.5" y="0.5" width="23" height="12" rx="3.6" fill="none" stroke="currentColor" strokeOpacity="0.4" />
      <rect x="2" y="2" width="20" height="9" rx="2.2" fill="currentColor" />
      <path d="M25 4.4v4.2a2.1 2.1 0 0 0 0 -4.2z" fill="currentColor" fillOpacity="0.45" />
    </svg>
  );
}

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
              <Cellular />
              <WifiGlyph />
              <Battery />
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
