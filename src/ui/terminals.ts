// The Linux tab's shells (LinuxPane), registered as they open, so agents can read (guestLogs.ts)
// what the user ran there and what it printed: the visible screen plus scrollback, as plain text.
import type { Terminal } from "@xterm/xterm";

const open = new Map<string, { label: string; term: Terminal }>();
let count = 0;

/** Registers a shell pane; returns the call that removes it. */
export function registerTerminal(id: string, term: Terminal): () => void {
  open.set(id, { label: `shell ${++count}`, term });
  return () => void open.delete(id);
}

/** The last `lines` lines of each open shell, trailing blank rows dropped. */
export function terminalText(lines: number): string {
  if (open.size === 0) return "No shell is open in the Terminal tab.";
  const out: string[] = [];
  for (const { label, term } of open.values()) {
    const buf = term.buffer.active;
    const rows: string[] = [];
    for (let i = 0; i < buf.length; i++) rows.push(buf.getLine(i)?.translateToString(true) ?? "");
    while (rows.length && !rows[rows.length - 1]!.trim()) rows.pop();
    out.push(`--- ${label} ---\n${rows.slice(-lines).join("\n") || "(empty)"}`);
  }
  return out.join("\n\n");
}
