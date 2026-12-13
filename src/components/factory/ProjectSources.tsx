import { Download, FolderDown, FolderInput, GitBranchPlus, Upload } from "lucide-react";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { canPickDirectory, downloadZip, saveToFolder } from "@/importDir";
import { useFactory } from "@/ui/factory";
import { openSource } from "@/ui/sources";
import { Avatar, GithubMark, useGithubAccount } from "./GithubAccount";
import { GithubDialog } from "./GithubDialog";
import { ImportFolderDialog, pickFolder } from "./ImportFolderDialog";

const item = "gap-2 text-[13px]";

/** The project menu's sources: GitHub and a local folder in, GitHub, a .zip and a folder out. */
export function ProjectSourcesItems({ run, close }: { run: (label: string, fn: () => Promise<void>) => Promise<void>; close: () => void }) {
  const who = useGithubAccount();
  const busy = useFactory((s) => s.busy);
  const name = useFactory((s) => s.projects.find((p) => p.id === s.projectId)?.name ?? "app");
  return (
    <>
      <DropdownMenuItem disabled={busy} className={item} onSelect={() => openSource({ kind: "import-github" })}>
        <GitBranchPlus className="size-3.5" /> New from GitHub repo…
      </DropdownMenuItem>
      <DropdownMenuItem disabled={busy} className={item} onSelect={() => { close(); void pickFolder(); }}>
        <FolderInput className="size-3.5" /> Import folder…
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem className={item} onSelect={() => openSource({ kind: "push" })}>
        <Upload className="size-3.5" /> Push to GitHub…
      </DropdownMenuItem>
      <DropdownMenuItem className={item} onSelect={() => void run("zip", async () => { await downloadZip(name); })}>
        <Download className="size-3.5" /> Download as .zip
      </DropdownMenuItem>
      {canPickDirectory() && (
        <DropdownMenuItem className={item} onSelect={() => void run("save", async () => { await saveToFolder(); })}>
          <FolderDown className="size-3.5" /> Save to folder…
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem className={item} onSelect={() => openSource({ kind: "github" })}>
        {who ? <Avatar account={who} className="size-3.5" /> : <GithubMark className="size-3.5" />}
        {who ? <span className="truncate">@{who.login}</span> : "Connect GitHub"}
      </DropdownMenuItem>
    </>
  );
}

/** The dialogs those items open; mounted once. */
export function ProjectSourcesDialogs() {
  return (
    <>
      <GithubDialog />
      <ImportFolderDialog />
    </>
  );
}
