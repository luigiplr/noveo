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

/**
 * The iframe's box for a device: its CSS width (and height when sideways), centred in the pane,
 * never wider or taller than the pane allows. Null for Desktop (the iframe fills the pane).
 */
export function deviceStyle(v: DeviceView): { width: string; height: string } | null {
  if (v.device === "desktop") return null;
  const [w, h] = DEVICE_SIZE[v.device];
  return v.rotated
    ? { width: `min(${h}px, 100% - 24px)`, height: `min(${w}px, 100% - 24px)` }
    : { width: `min(${w}px, 100% - 24px)`, height: "calc(100% - 24px)" };
}
