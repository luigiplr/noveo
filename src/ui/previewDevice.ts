// The preview's device: Desktop (the pane's width), Tablet (820 CSS px) or Phone (390), and
// whether it is turned sideways. Remembered in this browser; Desktop is the default.
import { useSyncExternalStore } from "react";

export type Device = "desktop" | "tablet" | "phone";
export type DeviceView = { device: Device; rotated: boolean };

/** Each device's CSS size, upright: width by height. */
export const DEVICE_SIZE: Record<Exclude<Device, "desktop">, [number, number]> = { tablet: [820, 1180], phone: [390, 844] };

const KEY = "noveo.previewDevice";
const listeners = new Set<() => void>();

function read(): DeviceView {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (v && (v.device === "tablet" || v.device === "phone")) return { device: v.device, rotated: !!v.rotated };
  } catch {}
  return { device: "desktop", rotated: false };
}

let view = read();
export const deviceView = () => view;
export function setDeviceView(next: Partial<DeviceView>) {
  view = { ...view, ...next };
  if (view.device === "desktop") view.rotated = false;
  try { localStorage.setItem(KEY, JSON.stringify(view)); } catch {}
  for (const l of listeners) l();
}
export const useDeviceView = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), deviceView);

/** The room the pane leaves around a device frame, in CSS px on each side. */
export const DEVICE_GAP = 12;

/**
 * A device frame in a pane of `paneW` by `paneH` CSS px: the iframe's own CSS size and the
 * scale that fits it in the pane (never above 1). The page always lays out at the device's
 * width; a narrower pane scales the whole frame down instead. Upright, the frame fills the
 * pane's height. Null for Desktop (the iframe fills the pane).
 */
export function deviceFit(v: DeviceView, paneW: number, paneH: number): { width: number; height: number; scale: number } | null {
  if (v.device === "desktop") return null;
  const [w, h] = DEVICE_SIZE[v.device];
  const roomW = Math.max(1, paneW - 2 * DEVICE_GAP), roomH = Math.max(1, paneH - 2 * DEVICE_GAP);
  if (v.rotated) {
    const scale = Math.min(1, roomW / h, roomH / w);
    return { width: h, height: w, scale };
  }
  const scale = Math.min(1, roomW / w);
  return { width: w, height: roomH / scale, scale };
}

/** The iframe's style for a fit: its CSS size, centred in the pane and scaled about its centre. */
export function deviceStyle(fit: { width: number; height: number; scale: number }) {
  const s = Math.round(fit.scale * 1e4) / 1e4;
  return {
    width: `${fit.width}px`,
    height: `${Math.round(fit.height)}px`,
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
