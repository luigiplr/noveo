// Light and dark follow the system unless the user picks one; the choice is kept here.
import { useEffect, useSyncExternalStore } from "react";

export type ThemeMode = "system" | "light" | "dark";
const KEY = "factory.theme";
const media = window.matchMedia("(prefers-color-scheme: dark)");
const listeners = new Set<() => void>();

let mode: ThemeMode = (() => {
  // Dark until the visitor picks otherwise (Settings → Appearance).
  try { return (localStorage.getItem(KEY) as ThemeMode) || "dark"; } catch { return "dark"; }
})();

const resolved = () => (mode === "system" ? (media.matches ? "dark" : "light") : mode);
function apply() {
  const dark = resolved() === "dark";
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
  for (const l of listeners) l();
}
apply();
media.addEventListener("change", apply);

export function setThemeMode(next: ThemeMode) {
  mode = next;
  try { localStorage.setItem(KEY, next); } catch {}
  apply();
}

const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l));
export function useTheme() {
  const m = useSyncExternalStore(subscribe, () => mode);
  const r = useSyncExternalStore(subscribe, resolved);
  return { mode: m, resolved: r as "light" | "dark" };
}

/** xterm's colours for the current theme, read from the CSS tokens. */
export function useXtermTheme(apply: (theme: Record<string, string>, dark: boolean) => void) {
  const { resolved: r } = useTheme();
  useEffect(() => {
    const css = getComputedStyle(document.documentElement);
    const v = (n: string) => css.getPropertyValue(n).trim();
    const dark = r === "dark";
    apply({
      background: v("--term-bg"),
      foreground: v("--foreground"),
      cursor: v("--agent"),
      cursorAccent: v("--term-bg"),
      selectionBackground: dark ? "#3a4a66" : "#cfe0ff",
      // Light: every slot dark enough for 4.5:1 on the white ground ("white" included, which
      // programs use for plain or dim text); xterm's minimumContrastRatio lifts the rest.
      black: dark ? "#2a2d33" : "#2b2e34",
      red: dark ? "#ff7b72" : "#b42318",
      green: dark ? "#7ee2a8" : "#116b33",
      yellow: dark ? "#e3c16f" : "#7a5200",
      blue: dark ? "#79b8ff" : "#1a4fb8",
      magenta: dark ? "#d2a8ff" : "#7b2fa8",
      cyan: dark ? "#76e3ea" : "#096570",
      white: dark ? "#d0d4da" : "#4b5059",
      brightBlack: dark ? "#8b929c" : "#5f6570",
      brightRed: dark ? "#ffa198" : "#a1201a",
      brightGreen: dark ? "#9eecc0" : "#0f5f2d",
      brightYellow: dark ? "#f0d58c" : "#6b4800",
      brightBlue: dark ? "#a5d0ff" : "#163f96",
      brightMagenta: dark ? "#e2c5ff" : "#6a2593",
      brightCyan: dark ? "#9cf0f5" : "#075560",
      brightWhite: dark ? "#f2f4f7" : "#1f2328",
    }, dark);
  }, [r, apply]);
}
