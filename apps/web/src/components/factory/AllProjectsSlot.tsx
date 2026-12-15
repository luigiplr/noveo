// The projects dialog's small, always-present entry points. Its full UI loads on first open and
// is prefetched at idle; the event and keyboard listener live here so a closed dialog costs none
// of its project tiles, settings pages or editor code at startup.
import { Suspense, useEffect, useState } from "react";
import Search from "lucide-react/icons/search";
import { useCollab } from "@/collab/session";
import { registerSlashCommand } from "./chat/commands";
import { lazyDialog, whenIdle } from "./lazyDialog";
import { ALL_PROJECTS_EVENT, openAllProjects, type AllProjectsRequest } from "./projectDialog";

const Dialog = lazyDialog(() => import("./AllProjects").then((m) => m.AllProjects));
registerSlashCommand({ id: "projects", description: "All your projects", icon: Search, run: () => { openAllProjects(); } });

export function AllProjectsSlot() {
  const [request, setRequest] = useState<AllProjectsRequest | null>(null);
  const guest = useCollab((s) => s.role === "guest" && s.phase === "live");
  useEffect(() => {
    if (guest) return;
    const show = (event: Event) => setRequest((event as CustomEvent<AllProjectsRequest>).detail ?? {});
    const onKey = (event: KeyboardEvent) => {
      // ⌘O / Ctrl+O, anywhere in the app (the browser's own Open file is no use here).
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "o") {
        event.preventDefault();
        setRequest({});
      }
    };
    window.addEventListener(ALL_PROJECTS_EVENT, show);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener(ALL_PROJECTS_EVENT, show); window.removeEventListener("keydown", onKey); };
  }, [guest]);
  useEffect(() => whenIdle(Dialog.preload), []);
  return request === null ? null : <Suspense fallback={null}><Dialog request={request} /></Suspense>;
}
