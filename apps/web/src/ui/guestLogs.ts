// The logs that live in the page, as files in the guest, so an agent's bash can read them like
// /tmp/next.log: the shells open in the Linux tab (what the user ran and what it printed,
// scrollback included) and how Linux started. They're written fresh just before a command or
// read that names them, so nothing is copied while no one is looking.
import { bootLog, writeGuestFile } from "@/linux";
import { terminalText } from "./terminals";

export const LOGS = "/tmp/noveo/";

/** One line for an agent's guide. */
export const LOGS_GUIDE = `Logs (read them with cat, tail or grep): the dev server's (next dev, or the framework's own) is /tmp/next.log; the shells the user has open in the Terminal tab, scrollback included, are ${LOGS}terminal.log; how Linux and the dev server started is ${LOGS}boot.log.`;

/** Writes fresh copies when `command` (or a path) names them. */
export async function refreshLogs(command: string): Promise<void> {
  if (!command.includes(LOGS)) return;
  try {
    await writeGuestFile(`${LOGS}terminal.log`, terminalText(2000) + "\n");
    await writeGuestFile(`${LOGS}boot.log`, bootLog().join("\n") + "\n");
  } catch {}
}
