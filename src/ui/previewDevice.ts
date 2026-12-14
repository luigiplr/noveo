// The preview's device: Desktop (the pane's width), Tablet (820 CSS px) or Phone (390), and
// whether it is turned sideways. Remembered in this browser. Web stacks start on Desktop; a mobile
// stack (Expo) starts on Phone, has no Desktop, and remembers its own choice apart from the web's.
import { useSyncExternalStore } from "react";

export type Device = "desktop" | "tablet" | "phone";
export type DeviceView = { device: Device; rotated: boolean };

/** Each device's CSS size, upright: width by height. */
export const DEVICE_SIZE: Record<Exclude<Device, "desktop">, [number, number]> = { tablet: [820, 1180], phone: [390, 844] };

/** Stacks whose apps are phone apps: no Desktop size. */
export const isMobileKind = (kind?: string) => kind === "expo";

type Lane = "web" | "mobile";
const KEY: Record<Lane, string> = { web: "noveo.previewDevice", mobile: "noveo.previewDevice.mobile" };
const listeners = new Set<() => void>();

function read(lane: Lane): DeviceView {
  try {
    const v = JSON.parse(localStorage.getItem(KEY[lane]) ?? "null");
    if (v && (v.device === "tablet" || v.device === "phone")) return { device: v.device, rotated: !!v.rotated };
  } catch {}
  return { device: lane === "mobile" ? "phone" : "desktop", rotated: false };
}

const views: Record<Lane, DeviceView> = { web: read("web"), mobile: read("mobile") };
const laneOf = (kind?: string): Lane => (isMobileKind(kind) ? "mobile" : "web");
export const deviceView = (kind?: string) => views[laneOf(kind)];
export function setDeviceView(next: Partial<DeviceView>, kind?: string) {
  const lane = laneOf(kind);
  const view = { ...views[lane], ...next };
  if (lane === "mobile" && view.device === "desktop") view.device = "phone";
  if (view.device === "desktop") view.rotated = false;
  views[lane] = view;
  try { localStorage.setItem(KEY[lane], JSON.stringify(view)); } catch {}
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => (listeners.add(l), () => { listeners.delete(l); });
export const useDeviceView = (kind?: string) => useSyncExternalStore(subscribe, () => deviceView(kind));

/** The room the pane leaves around a device frame, in CSS px on each side. */
export const DEVICE_GAP = 12;

/** The bezel drawn around each device's screen, in the device's CSS px (it scales with the frame). */
export const BEZEL: Record<Exclude<Device, "desktop">, number> = { tablet: 16, phone: 12 };

/**
 * A device frame in a pane of `paneW` by `paneH` CSS px: the iframe's own CSS size and the
 * scale that fits it, bezel and all, in the pane (never above 1). The page always lays out at
 * the device's width; a narrower pane scales the whole frame down instead. Upright, the frame
 * fills the pane's height. Null for Desktop (the iframe fills the pane).
 */
export function deviceFit(v: DeviceView, paneW: number, paneH: number): { width: number; height: number; scale: number; bezel: number } | null {
  if (v.device === "desktop") return null;
  const [w, h] = DEVICE_SIZE[v.device];
  const b = BEZEL[v.device];
  const roomW = Math.max(1, paneW - 2 * DEVICE_GAP), roomH = Math.max(1, paneH - 2 * DEVICE_GAP);
  if (v.rotated) {
    const scale = Math.min(1, roomW / (h + 2 * b), roomH / (w + 2 * b));
    return { width: h, height: w, scale, bezel: b };
  }
  const scale = Math.min(1, roomW / (w + 2 * b));
  return { width: w, height: Math.max(1, roomH / scale - 2 * b), scale, bezel: b };
}

/** The iframe's style for a fit (or, with `pad`, its frame's: that much bigger on each side), centred in the pane and scaled about its centre. */
export function deviceStyle(fit: { width: number; height: number; scale: number }, pad = 0) {
  const s = Math.round(fit.scale * 1e4) / 1e4;
  return {
    width: `${fit.width + 2 * pad}px`,
    height: `${Math.round(fit.height) + 2 * pad}px`,
    left: "50%",
    top: "50%",
    transform: s === 1 ? "translate(-50%, -50%)" : `translate(-50%, -50%) scale(${s})`,
  };
}

/** "75%" for a scaled-down frame, null at full size. */
export const scaleLabel = (scale: number | null) => (scale !== null && scale < 0.995 ? `${Math.round(scale * 100)}%` : null);

/**
 * How much the preview iframe is scaled on screen (1 when it isn't): its drawn width over its
 * CSS width. Page coordinates (getBoundingClientRect inside the frame) times this are pixels in
 * the pane.
 */
export function frameScale(frame: HTMLElement): number {
  const w = frame.offsetWidth;
  return w ? frame.getBoundingClientRect().width / w : 1;
}

// The scale the preview shows now (PreviewPane sets it), for the toolbar's "75%".
let scaleNow: number | null = null;
const scaleListeners = new Set<() => void>();
export function setDeviceScale(next: number | null) {
  if (next === scaleNow) return;
  scaleNow = next;
  for (const l of scaleListeners) l();
}
export const useDeviceScale = () => useSyncExternalStore((l) => (scaleListeners.add(l), () => scaleListeners.delete(l)), () => scaleNow);
