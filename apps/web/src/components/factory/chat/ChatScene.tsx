// The Chat's point scenes (chatField.ts) as React: loaded only when one shows, colour from
// the theme, a still frame for reduced motion, and nothing (the plain ground) without WebGL.
import { useEffect, useRef, useState } from "react";
import { useTheme } from "@/ui/theme";
import { cn } from "@/ui/utils";
import type { ChatField, ChatFieldMode } from "./chatField";

const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

function themeField(field: ChatField, dark: boolean) {
  const css = getComputedStyle(document.documentElement);
  field.setColors(css.getPropertyValue("--foreground").trim() || "#888", css.getPropertyValue("--agent").trim() || "#888", dark);
}

export function ChatScene({ mode, leaving = false, delay = 0, mark, className }: {
  mode: ChatFieldMode;
  /** Fade the points out (the real messages are fading in). */
  leaving?: boolean;
  /** Wait this long before making a WebGL context (so a short-lived scene never makes one). */
  delay?: number;
  /** Where the mark goes (empty mode): centre x, y and radius in the box's CSS pixels. */
  mark?: [number, number, number];
  className?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const field = useRef<ChatField | null>(null);
  const [made, setMade] = useState(0);
  const { resolved } = useTheme();

  useEffect(() => {
    let gone = false;
    const t = setTimeout(() => {
      void import("./chatField").then(({ createChatField }) => {
        if (gone || !host.current || !host.current.clientWidth) return;
        try {
          field.current = createChatField(host.current, mode, { still: reduced(), mark });
          // The theme before the first frame (the effect below keeps it in step after).
          themeField(field.current, document.documentElement.classList.contains("dark"));
          setMade((n) => n + 1);
        } catch (e) {
          console.warn("[chat] no WebGL for the chat's scene", e);
        }
      });
    }, delay);
    return () => {
      gone = true;
      clearTimeout(t);
      field.current?.dispose();
      field.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    if (field.current) themeField(field.current, resolved === "dark");
  }, [resolved, made]);

  useEffect(() => { if (leaving) field.current?.fadeOut(250); }, [leaving, made]);

  return <div ref={host} aria-hidden className={cn("pointer-events-none absolute", className)} />;
}
