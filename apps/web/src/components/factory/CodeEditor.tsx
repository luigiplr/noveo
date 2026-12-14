// The Files tab's editor: Monaco through @monaco-editor/react, one model per open file.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Editor } from "@monaco-editor/react";
import type { editor as MonacoEditor } from "monaco-editor";
import { defineThemes, languageOf, monaco, shikiReady } from "./monaco";
import { useTheme } from "@/ui/theme";
import { watchLayout } from "@/ui/popout";
import { useSharedModel } from "./collab/sharedEditor";

const uri = (path: string) => monaco.Uri.parse(`file:///home/user/app/${path}`);

/** What FilesPane does with the open files' models. */
export type EditorApi = {
  /** Puts what the disk now holds into the model, keeping the cursor and undo history. */
  setText(path: string, text: string): void;
  getText(path: string): string | null;
  /** Drops a closed file's model. */
  dispose(path: string): void;
  focus(): void;
};

export default function CodeEditor({ path, text, readOnly, onChange, onSave, onReady }: {
  path: string;
  /** The file's text when it is first opened. */
  text: string;
  readOnly: boolean;
  onChange: (path: string, value: string) => void;
  onSave: (path: string) => void;
  onReady: (api: EditorApi) => void;
}) {
  const { resolved } = useTheme();
  const editorRef = useRef<MonacoEditor.IStandaloneCodeEditor | null>(null);
  // Monaco's handlers are set once, on mount: they read the latest through these.
  const save = useRef(onSave);
  const pathRef = useRef(path);
  useLayoutEffect(() => {
    save.current = onSave;
    pathRef.current = path;
  });
  // In a shared session the model is the room's text, saved for everyone as it changes.
  const [mounted, setMounted] = useState<MonacoEditor.IStandaloneCodeEditor | null>(null);
  const shared = useSharedModel(mounted, useCallback(() => monaco.editor.getModel(uri(path)), [path]), path);

  useEffect(() => {
    // Monaco's own theme at once; Shiki's grammars and theme as soon as they've loaded.
    const name = defineThemes();
    monaco.editor.setTheme(name);
    let live = true;
    void shikiReady(name).then(() => { if (live) monaco.editor.setTheme(name); });
    return () => { live = false; };
  }, [resolved]);

  return (
    <Editor
      path={uri(path).toString()}
      defaultValue={text}
      defaultLanguage={languageOf(path)}
      language={languageOf(path)}
      theme={defineThemes()}
      loading={null}
      options={{
        readOnly,
        fontFamily: '"Geist Mono Variable", ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 12.5,
        lineHeight: 20,
        fontLigatures: false,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        automaticLayout: true,
        tabSize: 2,
        renderLineHighlight: "line",
        padding: { top: 10, bottom: 10 },
        scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
        overviewRulerBorder: false,
        hideCursorInOverviewRuler: true,
        guides: { indentation: true },
        stickyScroll: { enabled: false },
        smoothScrolling: true,
        bracketPairColorization: { enabled: true },
      }}
      onChange={(value) => { if (!shared.current) onChange(pathRef.current, value ?? ""); }}
      onMount={(ed) => {
        editorRef.current = ed;
        setMounted(ed);
        // automaticLayout's ResizeObserver only sees this window: follow the pane into a popup.
        const box = ed.getContainerDomNode();
        const stop = watchLayout(box, () => ed.layout());
        ed.onDidDispose(stop);
        ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => save.current(pathRef.current));
        onReady({
          setText(p, t) {
            const model = monaco.editor.getModel(uri(p));
            if (!model || model.getValue() === t) return;
            model.pushEditOperations([], [{ range: model.getFullModelRange(), text: t }], () => null);
          },
          getText: (p) => monaco.editor.getModel(uri(p))?.getValue() ?? null,
          dispose: (p) => monaco.editor.getModel(uri(p))?.dispose(),
          focus: () => ed.focus(),
        });
      }}
    />
  );
}
