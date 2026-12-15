import { useEffect, useState } from "react";
import { followNextLog, linuxBooted } from "@/linux";

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;

/** What one line of the dev server's log says it is doing now, or undefined for a line that says nothing new. */
function activityOf(raw: string): string | null | undefined {
  const line = raw.replace(ANSI, "").trim();
  const compiling = /^○ Compiling (\S+)/.exec(line);
  if (compiling) return `Compiling ${compiling[1]}`;
  if (/^✓ Compiled\b/.test(line)) return "Rendering the page";
  if (/^(GET|HEAD) \S+ \d{3} in /.test(line)) return "Loading the page";
  if (/^✓ Ready\b/.test(line)) return null;
  return undefined;
}

/**
 * While `on`, follows the dev server's log (one `tail -F` in the guest, closed when it turns
 * off) and gives what it is doing from its latest line: "Compiling /sightings/[id]", and so on.
 * Null until a line says.
 */
export function useDevActivity(on: boolean): string | null {
  const [activity, setActivity] = useState<string | null>(null);
  useEffect(() => {
    if (!on || !linuxBooted()) return;
    let gone = false;
    let close = () => {};
    void (async () => {
      const f = await followNextLog();
      if (gone) return f.close();
      close = f.close;
      const reader = f.output.getReader();
      const dec = new TextDecoder();
      let tail = "";
      for (;;) {
        const { value, done } = await reader.read().catch(() => ({ value: undefined, done: true }));
        if (done || gone) break;
        tail += dec.decode(value, { stream: true });
        const lines = tail.split(/\r?\n/);
        tail = lines.pop() ?? "";
        let now: string | null | undefined;
        for (const l of lines) { const a = activityOf(l); if (a !== undefined) now = a; }
        if (now !== undefined) setActivity(now);
      }
    })().catch(() => {});
    return () => { gone = true; close(); setActivity(null); };
  }, [on]);
  return activity;
}
