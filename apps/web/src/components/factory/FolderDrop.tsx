import { useRef, useState } from "react";
import FolderInput from "lucide-react/icons/folder-input";
import { addFiles, dropHasFiles, fromDataTransfer } from "@/importDir";
import { fileChanged, getState } from "@/ui/factory";
import { openSource } from "@/ui/sources";

/**
 * Drops on the Files pane: a folder opens "Import folder" (a new project); loose files are
 * written into the open project's root.
 */
export function useFolderDrop() {
  const [over, setOver] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const depth = useRef(0);
  const props = {
    onDragEnter: (e: React.DragEvent) => { if (!dropHasFiles(e.dataTransfer)) return; e.preventDefault(); depth.current++; setOver(true); },
    onDragOver: (e: React.DragEvent) => { if (dropHasFiles(e.dataTransfer)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } },
    onDragLeave: () => { if (--depth.current <= 0) { depth.current = 0; setOver(false); } },
    onDrop: async (e: React.DragEvent) => {
      if (!dropHasFiles(e.dataTransfer)) return;
      e.preventDefault();
      depth.current = 0;
      setOver(false);
      const folder = Array.from(e.dataTransfer.items).some((i) => i.webkitGetAsEntry?.()?.isDirectory);
      const picked = await fromDataTransfer(e.dataTransfer);
      if (!picked?.files.length) return;
      if (folder) return openSource({ kind: "folder", picked });
      if (getState().viewing !== null) return setNote("Go back to the live project to add files.");
      setNote(`Adding ${picked.files.length} file${picked.files.length === 1 ? "" : "s"}…`);
      try {
        await addFiles(picked.files);
        fileChanged();
        setNote(null);
      } catch (err) {
        setNote((err as Error).message);
      }
    },
  };
  const overlay = (over || note) && (
    <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center bg-background/80 backdrop-blur-[1px]">
      <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-foreground/30 px-8 py-6 text-center">
        <FolderInput className="size-5 text-muted-foreground" />
        <p className="text-ui font-medium">{over ? "Drop a folder to import it as a project" : note}</p>
        {over && <p className="text-xs text-muted-foreground">Files are added to this project.</p>}
      </div>
    </div>
  );
  return { props, overlay };
}
