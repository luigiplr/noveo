// A project open in another tab (src/ui/projectMove.ts): the dialog that moves it here, and the
// one the tab it left shows. Both have the same picture, two tabs and the project's logo in
// points going from the left one to the right (moveScene.ts): here the other tab is on the left,
// in the tab it left this one is.
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogMedia, DialogTitle } from "@/components/ui/dialog";
import { useFactory } from "@/ui/factory";
import { clearAway, closeAsk, moveHere, useMove, type MoveStep } from "@/ui/projectMove";
import { useTheme } from "@/ui/theme";
import { openAllProjects } from "./projectDialog";
import { markOf, ProjectMark } from "./wp/ProjectMark";

export function MoveProjectDialogs() {
  const ask = useMove((s) => s.ask);
  const away = useMove((s) => s.away);
  const projectId = useFactory((s) => s.projectId);
  // Another project opened here after this one left: the "moved" state is over.
  useEffect(() => { if (away && projectId && projectId !== away.id) clearAway(); }, [away, projectId]);

  if (ask) {
    const moving = ask.phase === "moving";
    return (
      <Dialog open onOpenChange={(open) => { if (!open && !moving) closeAsk(); }}>
        <DialogContent nested size="sm" aria-describedby={undefined} showCloseButton={!moving} onOpenAutoFocus={(e) => e.preventDefault()} onFocusOutside={(e) => e.preventDefault()}>
          <DialogMedia className="h-44"><MovePicture kind={ask.kind} moving={moving} step={moving ? ask.step : undefined} from="Other tab" to="This tab" /></DialogMedia>
          <DialogHeader>
            <DialogTitle>{ask.name} is open in another tab</DialogTitle>
          </DialogHeader>
          {ask.phase === "failed" && <DialogBody><p className="text-ui text-destructive">{ask.note}</p></DialogBody>}
          <DialogFooter>
            <Button variant="ghost" disabled={moving} onClick={closeAsk}>Cancel</Button>
            <Button disabled={moving} onClick={() => void moveHere(ask.id)}>
              {moving ? "Moving" : ask.phase === "failed" ? "Try again" : "Move it here"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }
  if (away) {
    return (
      // Nothing here saves the project any more: the dialog stays until another one opens.
      <Dialog open onOpenChange={() => {}}>
        <DialogContent size="sm" showCloseButton={false} onEscapeKeyDown={(e) => e.preventDefault()} onPointerDownOutside={(e) => e.preventDefault()} onOpenAutoFocus={(e) => e.preventDefault()}>
          <DialogMedia className="h-44"><MovePicture kind={away.kind} moving from="This tab" to="Other tab" /></DialogMedia>
          <DialogHeader>
            <DialogTitle>{away.name} moved to another tab</DialogTitle>
            <DialogDescription>It's open there now. Bring it back, or open another project here.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => openAllProjects()}>Open another project</Button>
            <Button onClick={() => void moveHere(away.id)}>Bring it back</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }
  return null;
}

/**
 * Where the logo is (0 the left tab, 1 the right) at each step of a move, and how long it takes
 * to get there: it sets off while the other tab lets go, creeps on while the project opens here
 * (that can take a while, so it eases slowly and never quite arrives), and lands when it's open.
 */
const STEPS: Record<MoveStep, [to: number, seconds: number]> = { asked: [0.45, 1.4], opening: [0.85, 6], done: [1, 0.6] };

/**
 * The two tabs and the project's logo, which goes from the left tab to the right while `moving`:
 * the move's progress, step by step when `step` is given, in one flight when not.
 * Without WebGL (or before three loads) the same story in plain marks; with reduced motion the
 * scene is still and jumps to where the logo ends up.
 */
export function MovePicture({ kind, path, moving, step, from, to }: { kind?: string; /** A logo path (24-unit SVG) to send across instead of the kind's mark. */ path?: string; moving: boolean; step?: MoveStep; from: string; to: string }) {
  const box = useRef<HTMLDivElement>(null);
  const scene = useRef<{ move(to: number, s: number): void; dispose(): void } | null>(null);
  const [to0, secs] = step ? STEPS[step] : moving ? [1, 1.6] : [0, 0];
  const target = useRef<[number, number]>([to0, secs]);
  const { resolved } = useTheme();
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let gone = false;
    void import("./moveScene").then(({ createMoveScene }) => {
      if (gone || !el.isConnected) return;
      const css = getComputedStyle(document.documentElement);
      const v = (k: string) => css.getPropertyValue(k).trim();
      try {
        scene.current = createMoveScene(el, { still: matchMedia("(prefers-reduced-motion: reduce)").matches, dark: resolved === "dark", fg: v("--foreground"), accent: v("--agent") || v("--primary"), path: path ?? markOf(kind).path, from: 0 });
        el.dataset.gl = "1";
        if (target.current[0] > 0) scene.current.move(...target.current);
      } catch (e) { console.warn("[move] no picture without WebGL", e); }
    });
    return () => { gone = true; scene.current?.dispose(); scene.current = null; delete el.dataset.gl; };
  }, [kind, path, resolved]);
  useEffect(() => {
    target.current = [to0, secs];
    // Back to 0 (a move that failed) sends the logo home.
    scene.current?.move(to0, to0 > 0 ? secs : 0.8);
  }, [to0, secs]);
  return (
    <div className="absolute inset-0">
      <div ref={box} role={step ? "progressbar" : undefined} aria-label={step ? "Moving" : undefined} aria-valuemin={step ? 0 : undefined} aria-valuemax={step ? 100 : undefined} aria-valuenow={step ? Math.round(to0 * 100) : undefined} aria-hidden={step ? undefined : true} className="group/move absolute inset-0">
        {/* Until the scene draws (and without WebGL): the logo in the tab it starts in. */}
        <div className="pointer-events-none absolute inset-0 grid grid-cols-2 place-items-center group-data-[gl]/move:hidden">
          {path ? <svg viewBox="0 0 24 24" className="size-8 fill-muted-foreground"><path d={path} /></svg> : <ProjectMark kind={kind} className="size-8 text-muted-foreground" />}
          <span />
        </div>
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-2 grid grid-cols-2 text-center text-2xs text-muted-foreground">
        <span>{from}</span>
        <span>{to}</span>
      </div>
    </div>
  );
}
