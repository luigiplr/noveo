// Projects in and out of the guest: a local folder (the File System Access API, an
// <input webkitdirectory>, or a drop) or a GitHub repository (src/github.ts) becomes a new project; the open
// project goes out as a .zip or into a folder on this computer.
//
// Files cross into the guest as zips (fflate) unpacked by busybox `unzip` (one exec per
// ~16 MiB, not one per file), and come out as one busybox `tar c` read back with modern-tar.
import type { Zippable } from "fflate";
import { APP_DIR, INSTALL_COMMAND, createProject, devWorkdir, ensureNextConfig, guestExec } from "@/linux";
import { projectChanged } from "@/ui/factory";
import { fetchFiles, repoTree, setLink } from "@/github";
import { dialogOpen, notifyAfter } from "@/ui/notify";
import { keep, MAX_BYTES, SKIP_DIRS, SKIP_FILES, type Picked, type PickedFile } from "@/importRules";
import { detectProject, type ProjectDetection } from "@/projectDetect";
import type { NodeKind } from "@/frameworks";

export type { Picked, PickedFile };
export { MAX_BYTES };

/** The folder the user picks with showDirectoryPicker (Chrome, Edge). */
export async function fromDirectoryHandle(dir: FileSystemDirectoryHandle): Promise<Picked> {
  const picked: Picked = { name: dir.name, files: [], skipped: new Map(), hasGit: false };
  async function walk(d: FileSystemDirectoryHandle, prefix: string) {
    for await (const [name, h] of (d as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
      const path = prefix + name;
      if (h.kind === "directory") {
        if (name === ".git") picked.hasGit = true;
        if (SKIP_DIRS.has(name)) { picked.skipped.set(path, (picked.skipped.get(path) ?? 0) + 1); continue; }
        await walk(h as FileSystemDirectoryHandle, path + "/");
      } else if (!SKIP_FILES.has(name)) {
        const f = await (h as FileSystemFileHandle).getFile();
        picked.files.push({ path, size: f.size, file: async () => f });
      }
    }
  }
  await walk(dir, "");
  return picked;
}

/** An <input type=file webkitdirectory> selection: paths are "<folder>/<path>". */
export function fromFileList(list: FileList | File[]): Picked {
  const files = Array.from(list);
  const top = files[0]?.webkitRelativePath.split("/")[0] ?? "folder";
  const picked: Picked = { name: top, files: [], skipped: new Map(), hasGit: false };
  for (const f of files) {
    const path = (f.webkitRelativePath || f.name).split("/").slice(f.webkitRelativePath ? 1 : 0).join("/");
    if (path && keep(path, picked)) picked.files.push({ path, size: f.size, file: async () => f });
  }
  return picked;
}

/** A drop: one folder becomes the project root; loose files (and several folders) keep their names. */
export async function fromDataTransfer(dt: DataTransfer): Promise<Picked | null> {
  const entries = Array.from(dt.items).map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e);
  const [first] = entries;
  if (!first) return null;
  const single = entries.length === 1 && first.isDirectory;
  const picked: Picked = { name: single ? first.name : "dropped files", files: [], skipped: new Map(), hasGit: false };
  const readAll = (d: FileSystemDirectoryEntry) =>
    new Promise<FileSystemEntry[]>((res, rej) => {
      const reader = d.createReader();
      const out: FileSystemEntry[] = [];
      const next = () => reader.readEntries((batch) => (batch.length ? (out.push(...batch), next()) : res(out)), rej);
      next();
    });
  const fileOf = (e: FileSystemFileEntry) => new Promise<File>((res, rej) => e.file(res, rej));
  async function walk(e: FileSystemEntry, prefix: string) {
    const path = prefix + e.name;
    if (e.isDirectory) {
      if (e.name === ".git") picked.hasGit = true;
      if (SKIP_DIRS.has(e.name)) { picked.skipped.set(path, (picked.skipped.get(path) ?? 0) + 1); return; }
      for (const c of await readAll(e as FileSystemDirectoryEntry)) await walk(c, path + "/");
    } else if (!SKIP_FILES.has(e.name)) {
      const f = await fileOf(e as FileSystemFileEntry);
      picked.files.push({ path, size: f.size, file: async () => f });
    }
  }
  if (single) for (const c of await readAll(entries[0] as FileSystemDirectoryEntry)) await walk(c, "");
  else for (const e of entries) await walk(e, "");
  return picked;
}

/** Whether a drop carries a folder (rather than text or a link). */
export const dropHasFiles = (dt: DataTransfer | null) => !!dt && Array.from(dt.types).includes("Files");

/** The files to copy, with or without .git. */
export const selected = (p: Picked, withGit: boolean) => p.files.filter((f) => withGit || !(f.path === ".git" || f.path.startsWith(".git/")));
export const totalBytes = (files: PickedFile[]) => files.reduce((n, f) => n + f.size, 0);

// --- archives ------------------------------------------------------------------------------
const dec = new TextDecoder();

/** Writes the files into `dir` in the guest: a zip (fflate, stored) per ~16 MiB, unpacked by busybox unzip. */
export async function writeFiles(files: PickedFile[], dir: string, progress: (done: number, total: number) => void) {
  const total = totalBytes(files);
  let done = 0, batch: Zippable = {}, size = 0;
  const flush = async () => {
    if (!size && !Object.keys(batch).length) return;
    const { zipSync } = await import("fflate");
    const zip = zipSync(batch, { level: 0 });
    const r = await guestExec("sh", ["-c", 'f=$(mktemp) && cat > "$f" && unzip -o -q "$f" -d "$1"; s=$?; rm -f "$f"; exit $s', "sh", dir], { input: zip, timeoutMs: 600_000 });
    if (r.exitCode !== 0) throw new Error(`unzip failed in Linux: ${dec.decode(r.stderr).trim().slice(0, 400)}`);
    batch = {};
    size = 0;
  };
  for (const f of files) {
    batch[f.path] = new Uint8Array(await (await f.file()).arrayBuffer());
    size += f.size;
    done += f.size;
    if (size > 16 * 2 ** 20) { await flush(); progress(done, total); }
  }
  await flush();
  progress(total, total);
}

// --- projects --------------------------------------------------------------------------------
export type Log = (line: string) => void;
export type ImportedProject = { id: string; name: string; kind: NodeKind; workdir?: string; monorepo: boolean };
export type ImportedRepo = ImportedProject & { owner: string; repo: string; branch: string; sha: string };
const shellQuote = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;

/**
 * A new project filled by `fill` (which puts the files in APP_DIR), then opened.
 * The starter's files are cleared first; node_modules and Turbopack's cache stay (shared).
 * A next.config of the project's own is kept beside the factory's (which the preview needs).
 */
export async function newProjectFrom(name: string, fill: (log: Log, projectId: string) => Promise<void>, opts: { install: boolean; log: Log; detection?: ProjectDetection }): Promise<ImportedProject> {
  const log: Log = (l) => { console.info("[import]", l); opts.log(l); };
  log(`Creating project “${name}”`);
  const detected = opts.detection ?? { kind: "next" as const, monorepo: false };
  const project = await createProject(name, { kind: detected.kind, ...(detected.workdir ? { workdir: detected.workdir } : {}) });
  await guestExec("sh", ["-c", `cd ${APP_DIR} && find . -mindepth 1 -maxdepth 1 ! -name node_modules ! -name .next -exec rm -rf {} +`]);
  try {
    await fill(log, project.id);
  } catch (e) {
    // The new project is open in Linux already: let the views follow it, then report.
    await Promise.race([projectChanged(), new Promise((r) => setTimeout(r, 8000))]).catch(() => {});
    throw e;
  }
  const configDir = detected.workdir ? `${APP_DIR}/${detected.workdir}` : APP_DIR;
  const moved = await guestExec("sh", ["-c", `cd ${shellQuote(configDir)} && for f in next.config.js next.config.mjs next.config.ts next.config.mts next.config.cjs; do [ -f "$f" ] && mv "$f" "factory-original.$f" && echo "$f"; done; true`]);
  const kept = dec.decode(moved.stdout).trim();
  if (kept) log(`Kept the project's ${kept.split("\n").join(", ")} as factory-original.* (the preview needs the factory's next.config.mjs).`);
  await ensureNextConfig();
  const hasPkg = (await guestExec("test", ["-f", `${APP_DIR}/package.json`])).exitCode === 0;
  if (opts.install && hasPkg) {
    log("Installing packages (bun reads the project's own lockfile, pnpm's or npm's included)…");
    const r = await guestExec("sh", ["-lc", `cd ${APP_DIR} && export CI=1 && (${INSTALL_COMMAND}) 2>&1 | tail -n 15`], { timeoutMs: 1_800_000 });
    for (const l of dec.decode(r.stdout).trim().split("\n").slice(-6)) if (l.trim()) log(l);
    if (r.exitCode !== 0) log("Installing failed; the files are in place. Run `bun install` from the Linux tab.");
  } else if (hasPkg) {
    log("Skipped installing: the project uses the shared node_modules as they are.");
  }
  // The views follow the new project; the preview's first render (which a repository that
  // is not a Next.js app never finishes) is not waited for past a few seconds.
  await Promise.race([projectChanged(), new Promise((r) => setTimeout(r, 8000))]);
  log("Opened.");
  return { id: project.id, name: project.name, kind: detected.kind, ...(detected.workdir ? { workdir: detected.workdir } : {}), monorepo: detected.monorepo };
}

/** A picked folder as a new project. */
export function importFolder(p: Picked, opts: { name: string; withGit: boolean; install: boolean; log: Log; progress: (done: number, total: number) => void }) {
  const files = selected(p, opts.withGit);
  if (totalBytes(files) > MAX_BYTES) throw new Error(`That is ${(totalBytes(files) / 2 ** 20).toFixed(0)} MiB; the limit is ${MAX_BYTES / 2 ** 20} MiB.`);
  return newProjectFrom(opts.name, async (log) => {
    log(`Copying ${files.length} files (${(totalBytes(files) / 2 ** 20).toFixed(1)} MiB) into Linux…`);
    await writeFiles(files, APP_DIR, opts.progress);
  }, opts);
}

/** Loose files dropped on the Files pane: written into the open project. */
export const addFiles = (files: PickedFile[], progress: (done: number, total: number) => void = () => {}) => writeFiles(files, APP_DIR, progress);

/** The open project's own files (no node_modules, .next or .git), from the guest. */
async function projectFiles(): Promise<Map<string, Uint8Array>> {
  const r = await guestExec("tar", ["cf", "-", "--exclude=./node_modules", "--exclude=*/node_modules", "--exclude=./.next", "--exclude=*/.next", "--exclude=./.git", "--exclude=*/.git", "--exclude=*/.turbo", "."], { timeoutMs: 300_000 });
  if (r.exitCode !== 0) throw new Error(`tar failed in Linux: ${dec.decode(r.stderr).trim().slice(0, 300)}`);
  // busybox writes GNU long names for paths over 100 bytes; modern-tar reads them.
  const { unpackTar } = await import("modern-tar");
  const out = new Map<string, Uint8Array>();
  for (const e of await unpackTar(r.stdout)) if (e.header.type === "file" && e.data) out.set(e.header.name.replace(/^\.\//, ""), e.data);
  return out;
}

/** Downloads the open project as <name>.zip. */
export async function downloadZip(name: string) {
  const [files, { zipSync }] = await Promise.all([projectFiles(), import("fflate")]);
  const zip = zipSync(Object.fromEntries(files), { level: 6 });
  const url = URL.createObjectURL(new Blob([zip], { type: "application/zip" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `${slug(name)}.zip` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return files.size;
}

/** The File System Access API's folder picker, which TypeScript's DOM types don't include yet. */
type WithPicker = { showDirectoryPicker(opts: { mode: "readwrite"; id: string }): Promise<FileSystemDirectoryHandle> };

/** Writes the open project into a folder the user picks (File System Access API). */
export async function saveToFolder() {
  const root = await (window as unknown as WithPicker).showDirectoryPicker({ mode: "readwrite", id: "v0id-save" });
  const files = await projectFiles();
  for (const [path, data] of files) {
    const parts = path.split("/");
    let dir = root;
    for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p, { create: true });
    const w = await (await dir.getFileHandle(parts.at(-1)!, { create: true })).createWritable();
    await w.write(data as BlobPart);
    await w.close();
  }
  return { folder: root.name, count: files.size };
}

export const canPickDirectory = () => typeof (window as unknown as Partial<WithPicker>).showDirectoryPicker === "function";
export const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "app";

/**
 * A GitHub repository as a new project, through the REST API (no git: github.com has no CORS
 * for it). The project remembers the repository, branch and commit, so Push goes back there.
 */
export function importRepo(repo: { owner: string; name: string; branch?: string }, opts: { name: string; log: Log; progress?: (done: number, total: number) => void }) {
  return notifyAfter(fetchRepo(repo, opts),
    { title: "Imported", body: opts.name, tag: "github", watching: dialogOpen },
    (e) => ({ title: "Import failed", body: (e instanceof Error ? e.message : String(e)).split("\n").pop(), tag: "github", watching: dialogOpen }));
}
async function fetchRepo(repo: { owner: string; name: string; branch?: string }, opts: { name: string; log: Log; progress?: (done: number, total: number) => void }) {
  // Read everything first, so a failure leaves no half-made project.
  opts.log(`Reading ${repo.owner}/${repo.name}…`);
  const tree = await repoTree(repo.owner, repo.name, repo.branch);
  if (tree.truncated) throw new Error("That repository has too many files for GitHub's tree API to list at once.");
  const picked: Picked = { name: repo.name, files: [], skipped: new Map(), hasGit: false };
  const wanted = tree.files.filter((f) => keep(f.path, picked));
  const bytes = wanted.reduce((n, f) => n + f.size, 0);
  if (bytes > MAX_BYTES) throw new Error(`That is ${(bytes / 2 ** 20).toFixed(0)} MiB; the limit is ${MAX_BYTES / 2 ** 20} MiB.`);
  opts.log(`Downloading ${wanted.length} files (${(bytes / 2 ** 20).toFixed(1)} MiB) at ${tree.branch} ${tree.sha.slice(0, 7)}…`);
  const data = await fetchFiles(repo.owner, repo.name, tree.sha, wanted, (n) => opts.progress?.(n, wanted.length));
  const files: PickedFile[] = wanted.map((f) => ({ path: f.path, size: f.size, file: async () => new File([data.get(f.path)! as BlobPart], f.path) }));
  const detection = detectProject(data.keys(), (path) => {
    const body = data.get(path);
    return body ? dec.decode(body) : undefined;
  });
  const labels = { next: "Next.js", vite: "Vite + React", static: "HTML", astro: "Astro", sveltekit: "SvelteKit", nuxt: "Nuxt", "react-router": "React Router", expo: "Expo" } as const;
  opts.log(`Detected ${labels[detection.kind]}${detection.workdir ? ` in ${detection.workdir}` : ""}${detection.monorepo ? " (workspace)" : ""}.`);
  const made = await newProjectFrom(opts.name, async (log, projectId) => {
    log("Writing the files into Linux…");
    await writeFiles(files, APP_DIR, () => {});
    await setLink(projectId, { owner: repo.owner, name: repo.name, branch: tree.branch, sha: tree.sha });
  }, { install: false, log: opts.log, detection });
  return { ...made, owner: repo.owner, repo: repo.name, branch: tree.branch, sha: tree.sha };
}

/** What the open project pushes: its files, less .gitignore's, with its own next.config back in place of the factory's. */
export async function filesToPush(): Promise<Map<string, Uint8Array>> {
  const files = await projectFiles();
  const { default: ignore } = await import("ignore");
  const ig = ignore().add(["node_modules/", ".next/", ".env", ".env*.local", ".DS_Store"]);
  const gi = files.get(".gitignore");
  if (gi) ig.add(dec.decode(gi));
  const out = new Map<string, Uint8Array>();
  for (const [path, data] of files) if (!ig.ignores(path)) out.set(path, data);
  // The factory's next.config.mjs exists for the preview (basePath /preview): never push it.
  const base = devWorkdir() ? `${devWorkdir()}/` : "";
  const originals = [...out.keys()].filter((p) => p.startsWith(`${base}factory-original.next.config.`));
  out.delete(`${base}next.config.mjs`);
  for (const o of originals) { out.set(o.replace("factory-original.", ""), out.get(o)!); out.delete(o); }
  return out;
}
