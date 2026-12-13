// y-monaco 0.1.6 points its types at a file it doesn't ship.
declare module "y-monaco" {
  import type * as Y from "yjs";
  import type { Awareness } from "y-protocols/awareness";
  import type { editor } from "monaco-editor";
  export class MonacoBinding {
    constructor(ytext: Y.Text, model: editor.ITextModel, editors?: Set<editor.IStandaloneCodeEditor>, awareness?: Awareness | null);
    destroy(): void;
  }
}
