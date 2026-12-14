// Agent tools for a Relay-authorized native workspace. They are added only while Relay reports
// an active grant. These deliberately don't call ui.changed: that refreshes the in-tab project's
// editor and preview, which are separate from the native folder.
import { hostList, hostRead, hostRun, hostWrite } from "@/host";
import type { HostTool } from "./types";

const SECRETS_FILE = /(^|\/)\.env(\..*)?\.local$/;
function notSecrets(path: string) {
  if (SECRETS_FILE.test(path.trim())) throw new Error("Native secret files aren't readable or writable through the agent.");
}

export function nativeHostTools(workspace: string): HostTool[] {
  return [
    {
      name: "host_list_files",
      description: `Lists files in the authorized native workspace (${workspace}), without dependencies, build output, Git internals or local secret files.`,
      idempotent: true,
      writes: false,
      inputSchema: { type: "object", properties: {} },
      async execute() {
        const result = await hostList();
        return result.files.join("\n") + (result.truncated ? "\n… file list truncated; narrow down with host_run and find" : "");
      },
    },
    {
      name: "host_read_file",
      description: "Reads a UTF-8 text file from the native workspace. Paths are relative to its root.",
      idempotent: true,
      writes: false,
      inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
      async execute(input) {
        const { path } = input as { path: string };
        notSecrets(path);
        return hostRead(path);
      },
    },
    {
      name: "host_write_file",
      description: "Creates or atomically replaces a file in the native workspace with the full content given. Paths are relative to its root.",
      idempotent: true,
      inputSchema: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] },
      async execute(input) {
        const { path, content } = input as { path: string; content: string };
        notSecrets(path);
        const bytes = await hostWrite(path, content);
        return `wrote ${path} (${bytes} bytes) in the native workspace`;
      },
    },
    {
      name: "host_edit_file",
      description: "Replaces one exact occurrence of old_text with new_text in a native-workspace file.",
      idempotent: false,
      inputSchema: { type: "object", properties: { path: { type: "string" }, old_text: { type: "string" }, new_text: { type: "string" } }, required: ["path", "old_text", "new_text"] },
      async execute(input) {
        const { path, old_text, new_text } = input as { path: string; old_text: string; new_text: string };
        notSecrets(path);
        const text = await hostRead(path);
        const at = text.indexOf(old_text);
        if (at < 0) throw new Error("old_text was not found; read the file again");
        if (text.indexOf(old_text, at + 1) >= 0) throw new Error("old_text occurs more than once; include more context");
        await hostWrite(path, text.slice(0, at) + new_text + text.slice(at + old_text.length));
        return `edited ${path} in the native workspace`;
      },
    },
    {
      name: "host_run",
      description: `Runs a command on the user's computer in ${workspace} (PowerShell on Windows, sh elsewhere), with their normal account permissions. Returns stdout/stderr and the exit code; 60 s limit. Stop cancels the process group. This is the native-first tool for local builds and tests. It does not run in the browser's Linux.`,
      idempotent: false,
      inputSchema: { type: "object", properties: { command: { type: "string" } }, required: ["command"] },
      async execute(input, { signal }) {
        const { command } = input as { command: string };
        const result = await hostRun(command, signal);
        return `${result.output}${result.output && result.note ? "\n" : ""}${result.note}`;
      },
    },
  ];
}
