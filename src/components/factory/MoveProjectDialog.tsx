// A project open in another tab (src/ui/projectMove.ts): the dialog that moves it here, and the
// one the tab it left shows. Both have the same picture, two tabs and the project's logo in
// points going from the left one to the right (moveScene.ts): here the other tab is on the left,
// in the tab it left this one is.
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogMedia, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { useFactory } from "@/ui/factory";
import { clearAway, closeAsk, moveHere, useMove } from "@/ui/projectMove";
import { useTheme } from "@/ui/theme";
import { openAllProjects } from "./AllProjects";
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
        <DialogContent nested size="sm" showCloseButton={!moving} onOpenAutoFocus={(e) => e.preventDefault()} onFocusOutside={(e) => e.preventDefault()}>
          <DialogMedia className="h-44"><MovePicture kind={ask.kind} moving={moving} from="Other tab" to="This tab" /></DialogMedia>
          <DialogHeader>
            <DialogTitle>{ask.name} is open in another tab</DialogTitle>
            <DialogDescription>Your browser won't switch tabs for us. Move it here and keep working in this tab.</DialogDescription>
          </DialogHeader>
          {ask.phase === "failed" && <DialogBody><p className="text-ui text-destructive">{ask.note}</p></DialogBody>}
          <DialogFooter>
            <Button variant="ghost" disabled={moving} onClick={closeAsk}>Cancel</Button>
            <Button disabled={moving} onClick={() => void moveHere(ask.id)}>
              {moving ? <><Spinner /> Moving</> : ask.phase === "failed" ? "Try again" : "Move it here"}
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
 * The two tabs and the project's logo, which goes from the left tab to the right while `moving`.
 * Without WebGL (or before three loads) the same story in plain marks; with reduced motion the
 * scene is still and jumps to where the logo ends up.
 */
function MovePicture({ kind, moving, from, to }: { kind?: string; moving: boolean; from: string; to: string }) {
  const box = useRef<HTMLDivElement>(null);
  const scene = useRef<{ move(to: number, s: number): void; dispose(): void } | null>(null);
  const movingNow = useRef(moving);
  movingNow.current = moving;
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
        scene.current = createMoveScene(el, { still: matchMedia("(prefers-reduced-motion: reduce)").matches, dark: resolved === "dark", fg: v("--foreground"), accent: v("--agent") || v("--primary"), path: markOf(kind).path, from: 0 });
        el.dataset.gl = "1";
        if (movingNow.current) scene.current.move(1, 1.6);
      } catch (e) { console.warn("[move] no picture without WebGL", e); }
    });
    return () => { gone = true; scene.current?.dispose(); scene.current = null; delete el.dataset.gl; };
  }, [kind, resolved]);
  useEffect(() => { if (moving) scene.current?.move(1, 1.6); }, [moving]);
  return (
    <div className="absolute inset-0">
      <div ref={box} aria-hidden className="group/move absolute inset-0">
        {/* Until the scene draws (and without WebGL): the logo in the tab it starts in. */}
        <div className="pointer-events-none absolute inset-0 grid grid-cols-2 place-items-center group-data-[gl]/move:hidden">
          <ProjectMark kind={kind} className="size-8 text-muted-foreground" />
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
