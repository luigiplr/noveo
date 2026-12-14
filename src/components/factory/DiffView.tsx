// The Versions panel's diff: Monaco's own diff editor (@monaco-editor/react), read-only, side by
// side when there is room and inline when the pane is narrow. Lazy, like CodeEditor.
import { useEffect, useRef } from "react";
import { DiffEditor } from "@monaco-editor/react";
import { defineThemes, languageOf, monaco, shikiReady } from "./monaco";
import { useTheme } from "@/ui/theme";
import { watchLayout } from "@/ui/popout";

export default function DiffView({ id, path, before, after, oneSide }: {
  /** Which version the sides belong to: models are keyed by it, apart from the editor's file:// ones. */
  id: string;
  path: string;
  before: string;
  after: string;
  /** A new or removed file: one column, not one side left empty. */
  oneSide?: boolean;
}) {
  const { resolved } = useTheme();
  useEffect(() => {
    const name = defineThemes();
    monaco.editor.setTheme(name);
    let live = true;
    void shikiReady(name).then(() => { if (live) monaco.editor.setTheme(name); });
    return () => { live = false; };
  }, [resolved]);

  // @monaco-editor/react disposes the models before the diff editor lets go of them, and Monaco
  // throws ("TextModel got disposed before DiffEditorWidget model got reset"). It keeps them
  // here (keepCurrent*Model) and disposes only the editor; the models go once it has (a task
  // later), so no diff still being computed loses its models either.
  const editor = useRef<import("monaco-editor").editor.IStandaloneDiffEditor | null>(null);
  useEffect(() => () => {
    const models = editor.current?.getModel();
    if (models) setTimeout(() => { models.original.dispose(); models.modified.dispose(); }, 0);
  }, []);

  const lang = languageOf(path);
  return (
    <DiffEditor
      original={before}
      modified={after}
      language={lang}
      originalModelPath={`version-before://${id}/${path}`}
      modifiedModelPath={`version-after://${id}/${path}`}
      keepCurrentOriginalModel
      keepCurrentModifiedModel
      theme={defineThemes()}
      loading={null}
      options={{
        readOnly: true,
        originalEditable: false,
        renderSideBySide: !oneSide,
        useInlineViewWhenSpaceIsLimited: true,
        renderSideBySideInlineBreakpoint: 720,
        hideUnchangedRegions: { enabled: true, contextLineCount: 3, minimumLineCount: 6, revealLineCount: 20 },
        renderOverviewRuler: false,
        renderMarginRevertIcon: false,
        renderGutterMenu: false,
        glyphMargin: false,
        folding: false,
        lineNumbersMinChars: 3,
        lineDecorationsWidth: 10,
        wordWrap: "on",
        diffWordWrap: "inherit",
        renderLineHighlight: "none",
        guides: { indentation: false },
        experimental: { showMoves: true },
        fontFamily: '"Geist Mono Variable", ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 12.5,
        lineHeight: 20,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        automaticLayout: true,
        padding: { top: 10, bottom: 10 },
        scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
        stickyScroll: { enabled: false },
      }}
      onMount={(ed) => {
        editor.current = ed;
        // automaticLayout only sees this window: follow the pane into a popup.
        const stop = watchLayout(ed.getContainerDomNode(), () => ed.layout());
        ed.onDidDispose(stop);
      }}
    />
  );
}
