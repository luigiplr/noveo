// Dialogs App.tsx shows that most visits never open: resetting a project (/clear), starting one
// after the last was deleted, and joining or leaving someone's session. Each loads the first time
// it opens, or earlier when the tab is idle (lazyDialog.tsx), not before the app's first render.
import { useEffect, useState } from "react";
import { useCollab } from "@/collab/session";
import { useFactory } from "@/ui/factory";
import { useStartOver } from "@/ui/factory/startOver";
import { JOIN } from "./collab/joinEvents";
import { lazyDialog, OnceOpen } from "./lazyDialog";

const ClearProjectDialog = lazyDialog(() => import("./ClearProjectDialog").then((m) => m.ClearProjectDialog));
const StartProjectDialog = lazyDialog(() => import("./StartProjectDialog").then((m) => m.StartProjectDialog));
const LeaveDialog = lazyDialog(() => import("./collab/JoinDialog").then((m) => m.LeaveDialog));

// The Join dialog opens on an event (openJoin) it listens for once mounted. The first one comes
// before its code does, so it's kept and sent again once the dialog listens: a child's effects run
// before its parent's, so JoinDialog's listener is up when JoinAgain's effect runs.
let first: { code?: string } | null = null;
const JoinDialog = lazyDialog(() => import("./collab/JoinDialog").then(({ JoinDialog: Join }) => function JoinAgain() {
  useEffect(() => {
    if (!first) return;
    const detail = first;
    first = null;
    window.dispatchEvent(new CustomEvent(JOIN, { detail }));
  }, []);
  return <Join />;
}));

export function RareDialogs() {
  const clear = useFactory((s) => s.confirmClear);
  const startOver = useStartOver() !== null;
  const guest = useCollab((s) => s.role === "guest");
  const [join, setJoin] = useState(false);
  useEffect(() => {
    if (join) return;
    const onJoin = (e: Event) => { first = (e as CustomEvent<{ code?: string }>).detail ?? {}; setJoin(true); };
    window.addEventListener(JOIN, onJoin);
    return () => window.removeEventListener(JOIN, onJoin);
  }, [join]);
  return (
    <>
      <OnceOpen open={clear} preload={ClearProjectDialog.preload}><ClearProjectDialog /></OnceOpen>
      <OnceOpen open={startOver} preload={StartProjectDialog.preload}><StartProjectDialog /></OnceOpen>
      <OnceOpen open={join} preload={JoinDialog.preload}><JoinDialog /></OnceOpen>
      {/* Leaving is only ever asked of a joiner: mounted (closed) once you are one. */}
      <OnceOpen open={guest} preload={LeaveDialog.preload}><LeaveDialog /></OnceOpen>
    </>
  );
}
