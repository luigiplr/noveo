// What iOS draws over an app at Tablet or Phone size: the status bar (time, signal, Wi-Fi,
// battery), the Dynamic Island on a phone, and the home indicator at the bottom. In the device's
// own CSS px, centred and scaled like the screen (deviceStyle), so it sits where iOS puts it.
// Over the app, the page sits in iOS's safe area (screenInsets) and the bars around it take the
// page's own colours, black or white ink to match, as Safari does (usePageTone); over the idle
// scene the ink is the theme's. The island is black either way. No pointer events.
import { cn } from "@/ui/utils";
import { deviceStyle, screenInsets, type Device } from "@/ui/previewDevice";
import { DEVICE_RADIUS } from "./DeviceChrome";
import type { PageTone } from "./usePageTone";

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
      <rect x="0.5" y="0.5" width="24" height="12" rx="3.8" fill="none" stroke="currentColor" strokeOpacity="0.35" />
      <rect x="2" y="2" width="21" height="9" rx="2.5" fill="currentColor" />
      <path d="M26 4.5v4a2 2 0 0 0 0 -4z" fill="currentColor" fillOpacity="0.4" />
    </svg>
  );
}

/** The status bar's type: iOS's own system font (SF Pro on a Mac), not the app's, at 17 px. */
const SYSTEM = "[font-family:-apple-system,BlinkMacSystemFont,system-ui,sans-serif] tracking-[-0.02em]";

export function IosChrome({ device, rotated, fit, over, tone }: { device: Exclude<Device, "desktop">; rotated: boolean; fit: Fit; over: "app" | "scene"; tone?: PageTone | null }) {
  const phone = device === "phone";
  const screen = { ...deviceStyle(fit), borderRadius: DEVICE_RADIUS[device] - fit.bezel };
  // A phone on its side hides the status bar, as iOS does.
  const bar = !(phone && rotated);
  const inset = screenInsets(device, rotated);
  const app = over === "app";
  // Over the app: the page's colours in the bars, the theme's until the page has been read.
  const top = app ? (tone?.top ?? "var(--background)") : undefined;
  const bottom = app ? (tone?.bottom ?? "var(--background)") : undefined;
  const ink = app && tone ? (tone.ink === "black" ? "text-black" : "text-white") : "text-foreground";
  return (
    <>
      <div aria-hidden style={screen} className={cn("pointer-events-none absolute z-10 origin-center overflow-hidden select-none", ink)}>
        {app && (
          <>
            {inset.top > 0 && <div className="absolute inset-x-0 top-0" style={{ height: inset.top, background: top }} />}
            {inset.bottom > 0 && <div className="absolute inset-x-0 bottom-0" style={{ height: inset.bottom, background: bottom }} />}
            {inset.left > 0 && <div className="absolute left-0" style={{ top: inset.top, bottom: inset.bottom, width: inset.left, background: top }} />}
            {inset.right > 0 && <div className="absolute right-0" style={{ top: inset.top, bottom: inset.bottom, width: inset.right, background: top }} />}
          </>
        )}
        {bar && (
          // On a phone the clock and the glyphs centre on the island's middle, each in its own ear.
          <div className={cn("absolute inset-x-0 top-0 flex items-center font-semibold tabular-nums", SYSTEM, phone ? "h-[54px] pt-[5px] text-heading" : "h-6 px-5 text-ui")}>
            <span className={cn(phone && "flex flex-1 justify-center pl-5")}>9:41</span>
            {phone && <span className="w-[126px]" />}
            <span className={cn("flex items-center gap-[5px]", phone ? "flex-1 justify-center pr-3" : "ml-auto")}>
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
