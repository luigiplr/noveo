// A project's sites for a component: read from this browser, and again whenever they're saved
// (a deploy's record, Project settings, the Publish dialog). Null while reading.
import { useEffect, useState } from "react";
import { sitesOf } from "./sites";
import { onSitesChange, projectPrefs } from "./store";
import type { Site } from "./types";

export function useProjectSites(projectId: string | null): { sites: Site[] | null; primary: string | null } {
  const [state, setState] = useState<{ for: string | null; sites: Site[] | null; primary: string | null }>({ for: null, sites: null, primary: null });
  // Another project: nothing shown until its sites are read, reset while rendering.
  if (state.for !== projectId) setState({ for: projectId, sites: null, primary: null });
  useEffect(() => {
    if (!projectId) return;
    let live = true;
    const read = () => void projectPrefs.get(projectId).then((p) => live && setState({ for: projectId, sites: sitesOf(p), primary: p.primary ?? null }), () => live && setState({ for: projectId, sites: [], primary: null }));
    read();
    const off = onSitesChange((id) => { if (id === projectId) read(); });
    return () => { live = false; off(); };
  }, [projectId]);
  return { sites: state.sites, primary: state.primary };
}
