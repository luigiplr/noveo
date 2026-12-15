// Start a project: the last project here was deleted (deleteProject, src/ui/factory/projects.ts),
// so nothing is open, and this asks what to build next, as the welcome does on a first visit
// (WelcomeBuild.tsx): the stack's logo in points on a laptop or a phone, then the choice. It stays
// until a project is made; there is nothing behind it to go back to.
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogMedia, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { projectChosen, useStartOver } from "@/ui/factory/startOver";
import { createProjectOfKind } from "@/ui/projectOfKind";
import type { ProjectKind } from "@/kinds";
import { StackPicture } from "./StackPicture";
import { BuildChoice, choiceFor, kindOf, type Area } from "./WelcomeBuild";

export function StartProjectDialog() {
  const after = useStartOver();
  return (
    <Dialog open={after !== null} onOpenChange={() => {}}>
      <DialogContent size="lg" showCloseButton={false} onEscapeKeyDown={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}>
        {/* Keyed by the deleted stack, so each time it opens it starts from that one. */}
        {after !== null && <Start key={after} from={after} />}
      </DialogContent>
    </Dialog>
  );
}

function Start({ from }: { from: ProjectKind }) {
  const [area, setArea] = useState<Area>(() => choiceFor(from).area);
  const [web, setWeb] = useState<ProjectKind>(() => choiceFor(from).web);
  const [busy, setBusy] = useState(false);
  const kind = kindOf(area, web);
  const create = () => {
    setBusy(true);
    createProjectOfKind(kind).then(
      () => projectChosen(),
      (e: unknown) => { console.error("[factory] start a project", e); toast.error("The project couldn't be made", { description: "Try again." }); setBusy(false); },
    );
  };
  return (
    <>
      <DialogMedia className="border-b-0 bg-transparent px-10 pt-7">
        <StackPicture kind={kind} device className="relative mx-auto aspect-[16/10] w-full max-w-[420px]" />
      </DialogMedia>
      <DialogHeader>
        <DialogTitle>What are we building next?</DialogTitle>
        <DialogDescription>That was your last project. Pick a stack for a new one.</DialogDescription>
      </DialogHeader>
      <DialogBody className="pt-0">
        <BuildChoice choice={{ area, web, setArea, setWeb }} className="mt-0" />
      </DialogBody>
      <DialogFooter className="items-center">
        <span className="mr-auto text-xs text-muted-foreground max-[420px]:hidden">Projects stay in this browser</span>
        <Button disabled={busy} onClick={create}>
          {busy && <Spinner />} Create project
        </Button>
      </DialogFooter>
    </>
  );
}
