import { useEffect, type ReactNode } from "react";
import { useFactory } from "@/ui/factory";
import { startWordPress } from "@/wp/controller";
import { PreviewPane } from "../PreviewPane";
import { WordPressPane, WordPressToolbar } from "./WordPressPane";

/** Whether the open project is a WordPress one. */
export function useIsWordPress() {
  return useFactory((s) => s.projects.find((p) => p.id === s.projectId)?.kind === "wordpress");
}

/**
 * The preview for the open project's kind: next dev's (PreviewPane), or the WordPress host's.
 * PreviewPane stays mounted (its frame is attached once), hidden behind a WordPress site.
 */
export function ProjectPreview() {
  const wp = useIsWordPress();
  useEffect(() => { startWordPress(); void import("@/pg").then((m) => m.startPostgres()); }, []);
  return (
    <>
      <div className="absolute inset-0" hidden={wp}><PreviewPane /></div>
      {wp && <WordPressPane />}
    </>
  );
}

/** The preview's toolbar for the open project's kind. */
export function ProjectToolbar({ next }: { next: ReactNode }) {
  return useIsWordPress() ? <WordPressToolbar /> : <>{next}</>;
}
