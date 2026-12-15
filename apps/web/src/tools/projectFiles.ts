// Binary project files for the media tools (optimize_images, convert_media, make_pdf, run_python): read and
// written whole through the guest, and globs matched against the project's file list.
import { minimatch } from "minimatch";
import { guestExec, listFiles, writeFile } from "@/linux";

/** An app-relative path, refused if it climbs out of the app. */
export function appPath(path: string): string {
  const p = String(path).trim().replace(/^\.?\/+/, "").replace(/^home\/user\/app\//, "");
  if (!p || p.split("/").includes("..")) throw new Error(`${path}: not a path inside the app.`);
  return p;
}

/** Paths as given, with each glob (`*`, `?`, `[`, `{`) replaced by the project files it matches. */
export async function expandPaths(patterns: string[]): Promise<string[]> {
  const out = new Set<string>();
  let files: string[] | undefined;
  for (const raw of patterns) {
    const pattern = appPath(raw);
    if (!/[*?[{]/.test(pattern)) { out.add(pattern); continue; }
    files ??= await listFiles();
    for (const f of files) if (minimatch(f, pattern, { dot: false })) out.add(f);
  }
  return [...out];
}

/** The file's bytes, or null when it isn't there. */
export async function readBytes(path: string, maxBytes: number): Promise<Uint8Array | null> {
  const size = await guestExec("stat", ["-c", "%s", "--", path]);
  if (size.exitCode !== 0) return null;
  const n = Number(new TextDecoder().decode(size.stdout).trim());
  if (n > maxBytes) throw new Error(`${path} is ${(n / 2 ** 20).toFixed(1)} MiB, over the ${Math.round(maxBytes / 2 ** 20)} MiB limit.`);
  const r = await guestExec("cat", ["--", path]);
  return r.exitCode === 0 ? r.stdout : null;
}

export const writeBytes = (path: string, bytes: Uint8Array) => writeFile(path, bytes);

export async function removeFile(path: string) {
  await guestExec("rm", ["-f", "--", path]);
}

/** A size as people read it. */
export const kb = (n: number) => (n >= 2 ** 20 ? `${(n / 2 ** 20).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
