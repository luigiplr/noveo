// What the WordPress UI does: new projects, restoring a backup, a live site's pull and push,
// and the project's PHP version.
import { APP_DIR, createProject, guestExec } from "@/linux";
import { updateList } from "@/projects";
import { getState, projectChanged, refreshProjects } from "@/ui/factory";
import { writeFiles, type PickedFile } from "@/importDir";
import { hostState, onHost, restoreBackup, siteSaved } from "./host";
import { slugOf, starterFiles, startNeedsSlug } from "./starter";
import { DEFAULT_PHP, type FileEntry, type PhpVersion, type RestoreResult, type WpSettings, type WpStart } from "./protocol";
import { syncProject } from "./sync";

const enc = new TextEncoder();

/** A new WordPress project, opened. Its site starts as the preview shows it. */
export async function createWordPressProject(name: string, start: WpStart, php: PhpVersion = DEFAULT_PHP, extra: Partial<WpSettings> = {}): Promise<string> {
  const title = name.trim() || "My site";
  const settings: WpSettings = { start, php, ...(startNeedsSlug(start) ? { slug: slugOf(title) } : {}), ...extra };
  const files = starterFiles(title, settings);
  const { packTar } = await import("modern-tar");
  const tar = await packTar(Object.entries(files).map(([path, text]) => {
    const body = enc.encode(text);
    return { header: { name: `./${path}`, size: body.length, mode: 0o644, type: "file" as const }, body };
  }));
  const p = await createProject(title, { kind: "wordpress", wp: settings, tar });
  await projectChanged();
  return p.id;
}

/** Changes the open WordPress project's settings (its PHP version, a linked site); the site restarts on a new PHP. */
export async function updateWordPressSettings(patch: Partial<WpSettings>) {
  const id = getState().projectId;
  if (!id) return;
  await updateList((list) => {
    const p = list.find((x) => x.id === id);
    if (p?.kind === "wordpress" && p.wp) p.wp = { ...p.wp, ...patch };
  });
  await refreshProjects();
}

/** Resolves once the open project's site is running (or rejects if it fails to start). */
export function siteReady(timeoutMs = 180_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = (fn: () => void) => { off(); clearTimeout(t); fn(); };
    const check = () => {
      const s = hostState();
      if (s.phase === "ready") done(resolve);
      else if (s.phase === "error") done(() => reject(new Error(s.error ?? "WordPress didn't start")));
    };
    const off = onHost(check);
    const t = setTimeout(() => done(() => reject(new Error("WordPress took too long to start"))), timeoutMs);
    check();
  });
}

/** Writes code files into the open project's folder in Linux. */
async function writeCode(files: FileEntry[], progress: (done: number, total: number) => void = () => {}) {
  const picked: PickedFile[] = files.map((f) => ({ path: f.path, size: f.data.length, file: async () => new File([f.data as BlobPart], f.path) }));
  await writeFiles(picked, APP_DIR, progress);
}

/**
 * A backup restored into a new WordPress project: the project opens, its site starts, the
 * backup's database and uploads go into the site and its code onto the disk.
 */
export async function restoreIntoNewProject(name: string, file: File, opts: { php?: PhpVersion; skipUploads: boolean; onStep?: (step: "project" | "site" | "restore" | "files" | "done") => void }): Promise<RestoreResult> {
  opts.onStep?.("project");
  await createWordPressProject(name, "backup", opts.php ?? DEFAULT_PHP);
  opts.onStep?.("site");
  await siteReady();
  opts.onStep?.("restore");
  const result = await restoreBackup(file.name, file, opts.skipUploads);
  opts.onStep?.("files");
  // The site saves to the host's storage while the code goes onto the disk: both before done.
  const t = performance.now();
  const took = (what: string) => () => console.info(`[wp] restore: ${what} ${((performance.now() - t) / 1000).toFixed(1)}s`);
  await Promise.all([writeCode(result.files).then(took("code onto the disk")), siteSaved().then(took("site saved"))]);
  const id = getState().projectId;
  if (id) await syncProject(id, true);
  opts.onStep?.("done");
  return result;
}

/** The open project's files under `folder` (e.g. plugins/acme), relative to it. */
export async function folderFiles(folder: string): Promise<FileEntry[]> {
  const r = await guestExec("sh", ["-c", `cd ${APP_DIR} && [ -d "$1" ] && tar cf - -C "$1" . || exit 3`, "sh", folder]);
  if (r.exitCode === 3) throw new Error(`There's no ${folder} folder in this project`);
  const { unpackTar } = await import("modern-tar");
  const out: FileEntry[] = [];
  for (const e of await unpackTar(r.stdout)) if (e.header.type === "file" && e.data) out.push({ path: e.header.name.replace(/^\.\//, ""), data: e.data });
  return out;
}

/** The plugin and theme folders in the open project, for Push. */
export async function codeFolders(): Promise<string[]> {
  const r = await guestExec("sh", ["-c", `cd ${APP_DIR} && for d in plugins/*/ themes/*/; do [ -d "$d" ] && echo "\${d%/}"; done; true`]);
  return new TextDecoder().decode(r.stdout).split("\n").map((l) => l.trim()).filter(Boolean);
}

// --- a linked live site (Noveo Connect, src/wp/connect.ts) -------------------------------------

/**
 * Pulls a linked site into the open WordPress project: its code onto the disk, its database
 * into the site (addresses rewritten to the preview's). Uploads stay on the live site.
 */
export async function pullLiveSite(site: string, onStep?: (step: "files" | "database" | "restore" | "done") => void): Promise<RestoreResult> {
  const { pullFiles, pullDatabase } = await import("./connect");
  const { zipSync } = await import("fflate");
  onStep?.("files");
  const files = await pullFiles(site, { uploads: false });
  onStep?.("database");
  const sql = await pullDatabase(site);
  onStep?.("restore");
  const tree: Record<string, Uint8Array> = { "database.sql": sql };
  for (const f of files) tree[`wp-content/${f.path}`] = f.data;
  const result = await restoreBackup(`${new URL(site).hostname}.zip`, zipSync(tree, { level: 0 }), true);
  await Promise.all([writeCode(result.files), siteSaved()]);
  const id = getState().projectId;
  if (id) await syncProject(id, true);
  onStep?.("done");
  return result;
}

/** Sends one plugin's or theme's folder from the open project to the linked site. */
export async function pushToLiveSite(site: string, folder: string): Promise<{ backup: string | null; files: number }> {
  const { pushFolder } = await import("./connect");
  const write = await folderFiles(folder);
  const r = await pushFolder(site, folder, write, []);
  return { backup: r.backup, files: write.length };
}
