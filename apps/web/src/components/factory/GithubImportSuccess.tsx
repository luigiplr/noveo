// The last step of a GitHub import: the repository has become an open project. MovePicture's
// Three.js points send the detected framework's mark from GitHub into a new project window;
// it loads three only here, pauses off screen, and has still/non-WebGL fallbacks.
import CircleCheck from "lucide-react/icons/circle-check";
import GitBranch from "lucide-react/icons/git-branch";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DialogBody, DialogDescription, DialogFooter, DialogHeader, DialogMedia, DialogTitle } from "@/components/ui/dialog";
import { kindOf } from "@/kinds";
import type { ImportedRepo } from "@/importDir";
import { MovePicture } from "./MoveProjectDialog";
import { ProjectMark } from "./wp/ProjectMark";

export function GithubImportSuccess({ result, onOpen }: { result: ImportedRepo; onOpen: () => void }) {
  const stack = kindOf(result.kind).label;
  return (
    <>
      <DialogMedia className="h-44 sm:h-48">
        <MovePicture kind={result.kind} moving from="GitHub" to="New project" />
        <div className="absolute top-3 right-12 flex items-center gap-1.5 rounded-full bg-ok/10 px-2 py-1 text-2xs text-ok-text">
          <CircleCheck className="size-3" /> Imported
        </div>
      </DialogMedia>
      <DialogHeader>
        <DialogTitle>{result.name} is ready</DialogTitle>
        <DialogDescription>
          {result.owner}/{result.repo} is now a {stack} project in this browser.
          {result.workdir ? ` The workspace app is ${result.workdir}.` : ""}
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <div className="flex min-w-0 items-center gap-3 rounded-lg border bg-surface/50 px-3 py-2.5">
          <ProjectMark kind={result.kind} className="size-5 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-ui font-medium">{result.name}</div>
            <div className="truncate text-xs text-muted-foreground">{stack}{result.monorepo ? " · Monorepo workspace" : ""}</div>
          </div>
          <Badge variant="secondary" className="max-w-36 gap-1 font-mono text-2xs font-normal">
            <GitBranch className="size-3 shrink-0" /><span className="truncate">{result.branch}</span>
          </Badge>
        </div>
      </DialogBody>
      <DialogFooter>
        <Button onClick={onOpen}>Open project</Button>
      </DialogFooter>
    </>
  );
}
