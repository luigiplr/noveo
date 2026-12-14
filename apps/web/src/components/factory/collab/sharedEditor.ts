// The editor in a shared session: the open file's Monaco model is bound to its Y.Text
// (y-monaco), so typing merges live, and everyone's cursor and selection show in their colour
// with their name.
import { useEffect, useRef } from "react";
import type { editor as MonacoEditor } from "monaco-editor";
import type { MonacoBinding } from "y-monaco";
import { getCollab, onCollab, present, sharedAwareness, sharedText } from "@/collab/session";

/**
 * Binds `path`'s model in `ed` to the session's text while live. The returned ref says whether
 * it's bound now (the editor's own dirty marks and saves stand aside then).
 */
export function useSharedModel(ed: MonacoEditor.IStandaloneCodeEditor | null, model: () => MonacoEditor.ITextModel | null, path: string) {
  const bound = useRef(false);
  useEffect(() => {
    if (!ed) return;
    let binding: MonacoBinding | null = null;
    let text: unknown = null;
    let live = true;
    const bind = async () => {
      const next = sharedText(path);
      if (next === text) return;
      text = next;
      binding?.destroy();
      binding = null;
      bound.current = false;
      const aw = sharedAwareness();
      const m = model();
      if (next && aw && m) {
        const { MonacoBinding } = await import("y-monaco");
        if (!live || text !== next) return;
        binding = new MonacoBinding(next, m, new Set([ed]), aw);
        bound.current = true;
      }
      present("file", next ? path : null);
    };
    void bind();
    const off = onCollab(() => { void bind(); paintCursors(); });
    paintCursors();
    return () => { live = false; off(); binding?.destroy(); bound.current = false; present("file", null); };
  }, [ed, path, model]);
  return bound;
}

/** Each person's caret, selection and name label, in their colour (y-monaco's class names). */
let painted = "";
function paintCursors() {
  const css = getCollab().peers.filter((p) => !p.self).map((p) => {
    const name = JSON.stringify(p.name).replace(/</g, "\\3c ");
    return `.yRemoteSelection-${p.id}{background:color-mix(in oklch,${p.color} 24%,transparent)}`
      + `.yRemoteSelectionHead-${p.id}{position:absolute;height:100%;box-sizing:border-box;border-left:2px solid ${p.color}}`
      + `.yRemoteSelectionHead-${p.id}::after{content:${name};position:absolute;left:-2px;top:-15px;padding:0 5px;border-radius:4px 4px 4px 0;background:${p.color};color:#000c;font:600 10.5px/15px var(--font-sans);white-space:nowrap;pointer-events:none;z-index:5}`;
  }).join("\n");
  if (css === painted) return;
  painted = css;
  let el = document.getElementById("collab-cursors");
  if (!el) { el = document.createElement("style"); el.id = "collab-cursors"; document.head.append(el); }
  el.textContent = css;
}
