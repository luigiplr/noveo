// A .zip as a picked folder (src/importRules.ts's Picked), for the Import folder dialog: opened
// as a file (the installed app's file handler) or shared to the app (src/ui/launch.ts).
import { unzipSync } from "fflate";
import { keep, MAX_BYTES, type Picked } from "./importRules.ts";

/** Whether a path inside a zip is safe to write: relative, with no "." or ".." parts. */
function safePath(p: string): boolean {
  if (!p || p.startsWith("/") || /^[A-Za-z]:/.test(p)) return false;
  return p.split("/").every((s) => s !== "" && s !== "." && s !== "..");
}

/**
 * The zip's files, as a folder named after it. When every file sits in one top folder (a GitHub
 * download, a zipped folder), that folder is the root and names the project. macOS's
 * __MACOSX/ copies are left out, and anything over MAX_BYTES unpacked is refused before unpacking.
 */
export function fromZip(fileName: string, zip: Uint8Array): Picked {
  let declared = 0;
  const entries = unzipSync(zip, {
    filter: (f) => {
      const p = f.name.replace(/\\/g, "/");
      if (p.endsWith("/") || p.startsWith("__MACOSX/")) return false;
      declared += f.originalSize;
      if (declared > MAX_BYTES) throw new Error(`That zip holds over ${MAX_BYTES / 2 ** 20} MiB; the limit is ${MAX_BYTES / 2 ** 20} MiB.`);
      return true;
    },
  });
  const files = Object.entries(entries)
    .map(([name, bytes]) => [name.replace(/\\/g, "/"), bytes] as const)
    .filter(([p]) => safePath(p));
  const tops = new Set(files.map(([p]) => (p.includes("/") ? p.slice(0, p.indexOf("/")) : "")));
  const [only] = tops;
  const top = tops.size === 1 && only ? only : null;
  const picked: Picked = { name: top ?? (fileName.replace(/\.zip$/i, "") || "imported"), files: [], skipped: new Map(), hasGit: false };
  for (const [p, bytes] of files) {
    const path = top ? p.slice(top.length + 1) : p;
    if (!keep(path, picked)) continue;
    const base = path.slice(path.lastIndexOf("/") + 1);
    picked.files.push({ path, size: bytes.length, file: async () => new File([bytes], base) });
  }
  return picked;
}
