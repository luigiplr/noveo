// The file the working scene shows (paneField.ts): the agent's latest file tool this turn,
// as it really is. A write shows the content it writes, typed from the top. An edit shows
// the lines around the change in the file, the lines it removes (red) and the ones it adds
// (green), with the file's own line numbers. A read shows the top of the file. It reads the
// transcript's tool items (their kept input), and cats the file for an edit's context and a
// read, once per call. No three here, so the hook doesn't pull in the scene.
import { useEffect, useMemo, useState } from "react";
import { readFile } from "@/linux";
import { useFactory, type ChatItem } from "@/ui/factory";
import { PAGE_ROWS, editRows, linesOf, plain, type CodePage, type CodeVerb } from "./codeRows";

export type { CodePage, CodeRow, CodeVerb } from "./codeRows";

type Tool = Extract<ChatItem, { kind: "tool" }>;

const verbOf = (name: string): CodeVerb | null =>
  /^write/.test(name) ? "new" : /^(edit|patch|str_replace)/.test(name) ? "edit" : /^read/.test(name) ? "open" : null;

const str = (i: Record<string, unknown>, ...keys: string[]) => {
  for (const k of keys) if (typeof i[k] === "string") return i[k] as string;
  return undefined;
};

/** The last file tool in this turn. */
function lastFileTool(chat: ChatItem[]): (Tool & { verb: CodeVerb; file: string }) | null {
  for (let k = chat.length - 1; k >= 0; k--) {
    const c = chat[k];
    if (c.kind === "user") return null;
    if (c.kind !== "tool") continue;
    const verb = verbOf(c.name), file = str(c.input ?? {}, "path", "file_path", "filePath") ?? c.arg;
    if (verb && file) return { ...c, verb, file: file.replace(/^\/home\/user\/app\//, "") };
  }
  return null;
}

/** The page the working scene shows, or null while there is none (the scene keeps its own). */
export function useCodePage(): CodePage | null {
  const chat = useFactory((s) => s.chat);
  const tool = useMemo(() => lastFileTool(chat), [chat]);
  const [read, setRead] = useState<{ key: string; text: string | null } | null>(null);
  const key = tool ? `${tool.callId}:${tool.verb}:${tool.file}` : "";
  const needsRead = !!tool && tool.verb !== "new";

  useEffect(() => {
    if (!needsRead || !tool) return;
    let gone = false;
    readFile(tool.file).then((text) => !gone && setRead({ key, text }), () => !gone && setRead({ key, text: null }));
    return () => { gone = true; };
    // One read per call: the key names it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return useMemo(() => {
    if (!tool) return null;
    const i = tool.input ?? {};
    if (tool.verb === "new") {
      const content = str(i, "content", "contents", "text") ?? "";
      return { key, file: tool.file, verb: "new", rows: plain(linesOf(content).slice(0, PAGE_ROWS), 1), first: 1 };
    }
    // An edit or a read waits for the file, so the scene goes straight to the real page.
    if (read?.key !== key) return null;
    if (tool.verb === "open") return read.text === null ? null : { key, file: tool.file, verb: "open", rows: plain(linesOf(read.text).slice(0, PAGE_ROWS)), first: 1 };
    const { rows, first } = editRows(str(i, "old_text", "old_string", "oldText") ?? "", str(i, "new_text", "new_string", "newText") ?? "", read.text);
    return { key, file: tool.file, verb: "edit", rows, first };
  }, [tool, key, read]);
}
