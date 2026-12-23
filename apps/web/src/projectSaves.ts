// The parts of saving a project (src/linux.ts) that need no Linux to run: which project and
// save a disk holds, and one save at a time. Pure, with no imports (scripts/project-saves.test.mjs).

/** Prints the disk's project and save, one `key=value` a line, so a missing file can't shift the other's place. */
export const HOLDS = `echo "id=$(cat ~/.factory/current 2>/dev/null)"; echo "rev=$(cat ~/.factory/rev 2>/dev/null)"`;

export function parseHolds(out: string): { id: string | null; rev: number } {
  const value = (key: string) => out.match(new RegExp(`^${key}=(.*)$`, "m"))?.[1]?.trim() ?? "";
  return { id: value("id") || null, rev: Number(value("rev")) || 0 };
}

/**
 * Marks `file` as "looked now", for a later `find -newer`. BusyBox compares whole seconds, so what
 * changed later in the same second would never be newer: the mark is a second old, and that second
 * is looked at twice.
 */
export const markLooked = (file: string) => `touch -d @$(( $(date +%s) - 1 )) ${file}`;

/**
 * Makes the folder the shell is in hold exactly the files of the tar in $1, leaving node_modules and
 * .next. Folders both have stay where they are: the dev server is watching them, and one that was
 * deleted and made again is a folder it no longer hears from (new pages were 404s for minutes).
 * What goes is removed before anything is written, so a name `tar tf` prints oddly is only written anew.
 */
export const SWAP_FILES = String.raw`set -e
# A git process can still be writing into .git (the versions' history) as it goes: tried a few times.
for i in 1 2 3 4 5; do rm -rf .git 2>/dev/null || true; [ -e .git ] || break; sleep 0.4; done
[ ! -e .git ] || { echo "could not clear the app's files" >&2; exit 1; }
# Folders end in a slash in both lists, so a file that became a folder goes too.
tar tf "$1" > "$1.want"
{ find . -mindepth 1 \( -path ./node_modules -o -path ./.next \) -prune -o -type d -print | sed 's,$,/,'
  find . -mindepth 1 \( -path ./node_modules -o -path ./.next \) -prune -o ! -type d -print; } > "$1.have"
awk 'NR == FNR { want[$0]; next } /^\.\// && !($0 in want) { sub(/\/$/, ""); print }' "$1.want" "$1.have" | tr '\n' '\0' | xargs -0 rm -rf --
# The same next.config is left alone: Next starts again when it's written, even with the same text.
same=; tar xOf "$1" ./next.config.mjs 2>/dev/null | cmp -s - next.config.mjs 2>/dev/null && same=--exclude=./next.config.mjs
tar xf "$1" $same
rm -f "$1" "$1.want" "$1.have"`;

/**
 * Runs `task` one call at a time: a call made during another waits for it, then runs. `busy` is
 * true only while one is running or waiting, and a task that failed doesn't stop the next.
 */
export function oneAtATime(task: () => Promise<void>) {
  let last: Promise<void> | null = null;
  return {
    get busy() { return last !== null; },
    /** Once nothing is running or waiting, however it ended. */
    settled: () => (last ?? Promise.resolve()).catch(() => {}),
    run(): Promise<void> {
      const mine = (last ?? Promise.resolve()).then(task, task);
      last = mine;
      const done = () => { if (last === mine) last = null; };
      mine.then(done, done);
      return mine;
    },
  };
}

/**
 * What `read` gives, or null for a project never saved (`rev` 0) that has no file. A saved one that
 * can't be read is tried again for a few seconds, then it's an error: never "no files".
 */
export async function readSaved(read: () => Promise<Uint8Array>, rev: number, wait = (ms: number) => new Promise((r) => setTimeout(r, ms))): Promise<Uint8Array | null> {
  for (let i = 0; ; i++) {
    try { return await read(); } catch (e) {
      if (rev === 0 && (e as Error).name === "NotFoundError") return null;
      if (i >= 12) throw new Error("This project's saved files couldn't be read. Nothing was changed. Reload the page to try again.", { cause: e });
      await wait(250);
    }
  }
}
