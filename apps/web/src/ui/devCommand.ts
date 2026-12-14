// `pnpm dev` (and `npm run dev`, `next dev`, `restart-next`) from an agent's shell, as on a
// laptop: it starts next dev, or says it already runs. The factory starts it at boot and its
// watchdog keeps it up, so the command goes to the factory rather than starting a second one
// in the foreground, which would hold the shell until the 60 s limit. It answers like the
// command would: the end of /tmp/next.log.
import { nextIsUp, nextLog, NEXT_PORT } from "@/linux";

const DEV = /^\s*(?:cd\s+\S+\s*&&\s*)?(?:(?:nohup|setsid)\s+)*(?:(?:pnpm|npm|yarn|bun)\s+(?:run\s+)?dev|(?:pnpm\s+exec\s+|npx\s+)?next\s+dev|restart-next)(?=\s|$)(?:[^;&|]|>&|&>)*&?\s*$/;

/** Whether `command` is one of the ways to start the dev server, on its own. */
export const isDevCommand = (command: string) => DEV.test(command);

const tail = async (n: number) => (await nextLog().catch(() => "")).trimEnd().split("\n").slice(-n).join("\n");

/** Runs it: the output and exit code `run` returns. */
export async function runDevCommand(): Promise<{ code: number; output: string }> {
  const where = `next dev --turbopack on port ${NEXT_PORT} (basePath /preview); its log is /tmp/next.log.`;
  if (await nextIsUp()) return { code: 0, output: `Already running: ${where}\n\n${await tail(15)}` };
  try {
    await (await import("./factory")).restartPreview();
    return { code: 0, output: `Started ${where} The preview runs on it now.\n\n${await tail(15)}` };
  } catch (e) {
    return { code: 1, output: `next dev did not come up: ${(e as Error).message}\n\n${await tail(30)}` };
  }
}
