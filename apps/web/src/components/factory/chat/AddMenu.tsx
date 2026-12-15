// The composer's "+" menu, beside the model and mode pickers: files and photos for this message,
// a folder copied into the open project, and GitHub (connect this project to a repo, or start one from a repo).
import { useRef } from "react";
import { ComposerPrimitive, useAui, useAuiState } from "@assistant-ui/react";
import FolderGit2 from "lucide-react/icons/folder-git-2";
import FolderPlus from "lucide-react/icons/folder-plus";
import Paperclip from "lucide-react/icons/paperclip";
import Plus from "lucide-react/icons/plus";
import { toast } from "sonner";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { canPickDirectory, fromDirectoryHandle, fromFileList, MAX_BYTES, selected, totalBytes, writeFiles, type Picked } from "@/importDir";
import { APP_DIR, guestExec } from "@/linux";
import { useFactory } from "@/ui/factory";
import { openSource } from "@/ui/sources";
import { GithubMark } from "../GithubAccount";

const item = "gap-2.5 text-ui";

/** A folder on this computer: the File System Access API where there is one, else <input webkitdirectory>. */
async function chooseFolder(): Promise<Picked | null> {
  if (canPickDirectory()) {
    try {
      const picker = window as unknown as { showDirectoryPicker(o: { id: string; mode: "read" }): Promise<FileSystemDirectoryHandle> };
      return await fromDirectoryHandle(await picker.showDirectoryPicker({ id: "noveo-add-folder", mode: "read" }));
    } catch (e) {
      if ((e as DOMException).name !== "AbortError") console.warn("[add folder]", e);
      return null;
    }
  }
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement("input"), { type: "file", multiple: true });
    input.setAttribute("webkitdirectory", "");
    input.onchange = () => resolve(input.files?.length ? fromFileList(input.files) : null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

/** Copies the folder into the project under its own name (name-2, name-3… if that's taken), and says where. */
async function addFolder(picked: Picked): Promise<string | null> {
  const files = selected(picked, false);
  if (!files.length) { toast.error(`${picked.name} has no files to add`); return null; }
  if (totalBytes(files) > MAX_BYTES) { toast.error(`${picked.name} is too big to add`); return null; }
  const base = picked.name.replace(/[^\w.-]+/g, "-").replace(/^[.-]+/, "") || "folder";
  let dir = base;
  for (let n = 2; (await guestExec("test", ["-e", `${APP_DIR}/${dir}`])).exitCode === 0; n++) dir = `${base}-${n}`;
  const id = toast.loading(`Adding ${dir}/…`);
  try {
    await writeFiles(files, `${APP_DIR}/${dir}`, () => {});
    toast.success(`Added ${dir}/ to the project`, { id });
    return dir;
  } catch (e) {
    toast.error(`Couldn't add ${dir}/`, { id, description: (e as Error).message });
    return null;
  }
}

export function AddMenu() {
  const aui = useAui();
  const text = useAuiState((s) => s.composer.text);
  const attach = useRef<HTMLButtonElement>(null);
  const ready = useFactory((s) => s.linuxReady);
  const wordpress = useFactory((s) => s.projects.find((p) => p.id === s.projectId)?.kind === "wordpress");

  async function folder() {
    const picked = await chooseFolder();
    const dir = picked && (await addFolder(picked));
    if (!dir) return;
    // The agent learns of it from the message.
    const note = `I added the folder \`${dir}/\` to the project.`;
    aui.composer.setText(text.trim() ? `${text.trimEnd()}\n\n${note}` : `${note} `);
    document.querySelector<HTMLTextAreaElement>(".chat-input")?.focus();
  }

  return (
    <>
      {/* assistant-ui's own picker, clicked from the menu: its file input and the adapters' accept list. */}
      <ComposerPrimitive.AddAttachment asChild>
        <button ref={attach} type="button" hidden tabIndex={-1} aria-hidden />
      </ComposerPrimitive.AddAttachment>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="icon" aria-label="Add" className="size-7 rounded-lg text-muted-foreground hover:text-foreground data-[state=open]:bg-accent data-[state=open]:text-foreground">
            <Plus className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="w-60">
          <DropdownMenuItem className={item} onSelect={() => attach.current?.click()}>
            <Paperclip className="size-4 text-muted-foreground" /> Files and photos
          </DropdownMenuItem>
          <DropdownMenuItem className={item} disabled={!ready || wordpress} onSelect={() => void folder()}>
            <FolderPlus className="size-4 text-muted-foreground" /> Folder
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem className={item} onSelect={() => openSource({ kind: "push" })}>
            <GithubMark className="size-4" /> Connect a GitHub repo
          </DropdownMenuItem>
          <DropdownMenuItem className={item} onSelect={() => openSource({ kind: "import-github" })}>
            <FolderGit2 className="size-4 text-muted-foreground" /> New project from a repo
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
