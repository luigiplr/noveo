// The Linux tab's shell. With linux.ts's spawnShell (an interactive sh with a pty), xterm
// talks to it directly. Without it, a line-mode shell: xterm edits the line, and each
// command runs through exec() in the current directory, which is carried between commands.
import type { Terminal } from "@xterm/xterm";
import * as linux from "@/linux";
import { linuxReady } from "./factory";

export type Shell = {
  output: ReadableStream<Uint8Array>;
  write(data: string | Uint8Array): void;
  resize(cols: number, rows: number): void;
  close(): void;
  /** The shell's working directory now. */
  cwd?(): Promise<string | null>;
  ended?: Promise<{ type: string }>;
};
type SpawnShell = (opts: { cols: number; rows: number; cwd?: string }) => Shell | Promise<Shell>;

export type Attached = { resize(): void; dispose(): void; mode: "pty" | "line"; cwd(): Promise<string | null> };
/** `cwd`: where the shell starts (the app if it is gone); `onExit`: the shell ended by itself (`exit`, Ctrl+D). */
export type AttachOptions = { cwd?: string; onExit?: () => void };

export async function attachShell(term: Terminal, opts: AttachOptions = {}): Promise<Attached> {
  await linuxReady;
  const spawn = (linux as unknown as { spawnShell?: SpawnShell }).spawnShell;
  if (typeof spawn !== "function") return attachLineShell(term);
  const size = { cols: term.cols, rows: term.rows };
  let shell: Shell;
  try {
    shell = await spawn(opts.cwd ? { ...size, cwd: opts.cwd } : size);
  } catch (e) {
    if (!opts.cwd) throw e;
    shell = await spawn(size); // the folder it was in is gone
  }
  return attachPty(term, shell, opts.onExit);
}

function attachPty(term: Terminal, shell: Shell, onExit?: () => void): Attached {
  let open = true;
  const reader = shell.output.getReader();
  void (async () => {
    for (;;) {
      const { value, done } = await reader.read().catch(() => ({ value: undefined, done: true }));
      if (done || !open) break;
      if (value) term.write(new Uint8Array(value));
    }
    if (open) term.write("\r\n\x1b[2m[shell exited]\x1b[0m\r\n");
  })();
  void shell.ended?.then((end) => { if (open && end.type === "exit" && onExit) onExit(); }, () => {});
  const sub = term.onData((d) => shell.write(d));
  return {
    mode: "pty",
    cwd: () => shell.cwd?.() ?? Promise.resolve(null),
    resize: () => shell.resize(term.cols, term.rows),
    dispose() {
      open = false;
      sub.dispose();
      reader.cancel().catch(() => {});
      shell.close();
    },
  };
}

function attachLineShell(term: Terminal): Attached {
  let cwd = linux.APP_DIR;
  let line = "";
  let cursor = 0;
  let running = false;
  const history: string[] = [];
  let hi = 0;
  const short = () => cwd.replace(/^\/home\/user/, "~");
  const prompt = () => term.write(`\x1b[38;5;75muser@unkernel\x1b[0m:\x1b[1m${short()}\x1b[0m$ `);
  const redraw = () => {
    term.write("\r\x1b[2K");
    prompt();
    term.write(line);
    const back = line.length - cursor;
    if (back > 0) term.write(`\x1b[${back}D`);
  };

  term.write("\x1b[2mLine mode: no job control or full-screen programs.\x1b[0m\r\n");
  prompt();

  async function run(cmd: string) {
    running = true;
    const marker = "__FACTORY_CWD__";
    const r = await linux.exec(`cd '${cwd.replace(/'/g, "'\\''")}' 2>/dev/null; ${cmd}\n__s=$?; printf '\\n${marker}%s' "$PWD"; exit $__s`, 120_000);
    let out = r.output;
    const at = out.lastIndexOf(marker);
    if (at >= 0) {
      cwd = out.slice(at + marker.length).trim() || cwd;
      out = out.slice(0, at).replace(/\n$/, "");
    }
    if (out) term.write(out.replace(/\r?\n/g, "\r\n") + "\r\n");
    if (r.code === null) term.write("\x1b[33m[stopped after 120 s]\x1b[0m\r\n");
    else if (r.code !== 0) term.write(`\x1b[2m[exit ${r.code}]\x1b[0m\r\n`);
    running = false;
    prompt();
  }

  const sub = term.onData((d) => {
    if (running) return;
    if (d === "\r") {
      term.write("\r\n");
      const cmd = line.trim();
      line = "";
      cursor = 0;
      if (!cmd) return prompt();
      if (cmd === "clear") { term.clear(); term.write("\x1b[2J\x1b[H"); return prompt(); }
      history.push(cmd);
      hi = history.length;
      void run(cmd);
    } else if (d === "\x7f") {
      if (cursor > 0) { line = line.slice(0, cursor - 1) + line.slice(cursor); cursor--; redraw(); }
    } else if (d === "\x03") {
      term.write("^C\r\n"); line = ""; cursor = 0; prompt();
    } else if (d === "\x0c") {
      term.clear(); redraw();
    } else if (d === "\x1b[A") {
      if (hi > 0) { line = history[--hi]; cursor = line.length; redraw(); }
    } else if (d === "\x1b[B") {
      if (hi < history.length) { hi++; line = history[hi] ?? ""; cursor = line.length; redraw(); }
    } else if (d === "\x1b[D") {
      if (cursor > 0) { cursor--; term.write(d); }
    } else if (d === "\x1b[C") {
      if (cursor < line.length) { cursor++; term.write(d); }
    } else if (!d.startsWith("\x1b")) {
      const text = d.replace(/[\r\n]+/g, " ");
      line = line.slice(0, cursor) + text + line.slice(cursor);
      cursor += text.length;
      redraw();
    }
  });
  return { mode: "line", resize() {}, dispose: () => sub.dispose(), cwd: async () => cwd };
}
