// The chosen stack's logo in points (stackScene.ts), re-forming as the stack changes: New project's
// picture (wp/NewProjectDialog.tsx) and Start a project's (StartProjectDialog.tsx), there on the
// welcome's laptop or phone (WelcomeBuild.tsx). three loads with the picture; without WebGL the
// logo is drawn plainly instead.
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { ProjectKind } from "@/kinds";
import { useTheme } from "@/ui/theme";
import type { StackScene } from "./stackScene";
import { BuildArt, deviceOf, PLACE } from "./WelcomeBuild";
import { markOf, ProjectMark } from "./wp/ProjectMark";

/** `device`: the logo on the stack's laptop or phone, which needs a 16:10 box. */
export function StackPicture({ kind, device, className }: { kind: ProjectKind; device?: boolean; className?: string }) {
  const place = device ? PLACE[deviceOf(kind)] : undefined;
  const box = useRef<HTMLDivElement>(null);
  const scene = useRef<StackScene | null>(null);
  const [gl, setGl] = useState<"loading" | "on" | "off">("loading");
  const { resolved } = useTheme();
  const now = useEffectEvent(() => ({ mark: markOf(kind), place }));
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let gone = false;
    void import("./stackScene").then(({ createStackScene }) => {
      if (gone || !el.isConnected) return;
      const css = getComputedStyle(document.documentElement);
      try {
        scene.current = createStackScene(el, { still: matchMedia("(prefers-reduced-motion: reduce)").matches, dark: resolved === "dark", fg: css.getPropertyValue("--foreground").trim(), ...now() });
        setGl("on");
      } catch (e) { console.warn("[stack picture] no picture without WebGL", e); setGl("off"); }
    }, () => setGl("off"));
    return () => { gone = true; scene.current?.dispose(); scene.current = null; };
  }, [resolved]);
  const shown = useRef(kind);
  useEffect(() => {
    if (shown.current === kind) return;
    shown.current = kind;
    scene.current?.show(markOf(kind), place);
  }, [kind, place]);
  return (
    <div className={className}>
      <div ref={box} className="absolute inset-0" />
      {device ? <BuildArt kind={kind} mark={gl !== "on"} /> : gl === "off" && <div className="absolute inset-0 grid place-items-center pb-16"><ProjectMark kind={kind} className="size-20 text-muted-foreground/50" /></div>}
    </div>
  );
}
