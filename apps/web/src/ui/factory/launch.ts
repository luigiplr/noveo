// The installed app's launches (public/manifest.webmanifest):
// - a .zip opened with Noveo (file_handlers) opens the Import folder dialog with its files;
// - a project link (/app/<id>) launched into the open window (launch_handler focus-existing)
//   opens that project;
// - files shared to Noveo (share_target) are kept in Cache Storage by the Service Worker
//   (public/shell-sw.js), which tells this page; the first .zip among them is imported the same way.
import { openSource } from "../sources";
import { urlProject } from "@/projectUrl";
import { openProject } from "./projects";
import { getState, linuxReady, set } from "./store";

/** The Service Worker's inbox for shared files (public/shell-sw.js). */
const SHARE_INBOX = "share-inbox-v1";
const PROJECT_PATH = /^\/app\/([A-Za-z0-9_-]{1,64})\/?$/;

type LaunchParams = { targetURL?: string; files: readonly FileSystemHandle[] };
type LaunchQueue = { setConsumer(consumer: (params: LaunchParams) => void): void };

const isZip = (f: File) => /\.zip$/i.test(f.name) || /^application\/(x-)?zip(-compressed)?$/.test(f.type);

async function importZip(file: File) {
  if (!isZip(file)) { set({ notice: "Only .zip files can be imported." }); return; }
  try {
    const { fromZip } = await import("@/zipImport");
    openSource({ kind: "folder", picked: fromZip(file.name, new Uint8Array(await file.arrayBuffer())) });
  } catch (e) {
    set({ notice: `Couldn't open ${file.name}. ${(e as Error).message}` });
  }
}

async function openTarget(url: string) {
  const id = PROJECT_PATH.exec(new URL(url, location.href).pathname)?.[1];
  // A cold launch opened the page at that address, and it opens the project itself.
  if (!id || id === urlProject()) return;
  await linuxReady;
  if (!getState().projects.some((p) => p.id === id)) { set({ notice: "That project isn't in this browser." }); return; }
  await openProject(id).catch((e: unknown) => set({ notice: (e as Error).message }));
}

let taking: Promise<void> = Promise.resolve();
/** Takes what was shared from the inbox (one call at a time, so nothing is imported twice). */
function takeShared() {
  taking = taking.then(async () => {
    if (!("caches" in window)) return;
    const cache = await caches.open(SHARE_INBOX);
    const files: File[] = [];
    for (const key of await cache.keys()) {
      const res = await cache.match(key);
      await cache.delete(key);
      if (res) files.push(new File([await res.blob()], decodeURIComponent(res.headers.get("x-file-name") ?? "shared.zip"), { type: res.headers.get("content-type") ?? "" }));
    }
    const zip = files.find(isZip) ?? files[0];
    if (zip) await importZip(zip);
  }).catch(() => {});
  return taking;
}

/** Once, when the app starts. */
export function listenForLaunches() {
  const queue = (window as Window & { launchQueue?: LaunchQueue }).launchQueue;
  queue?.setConsumer((params) => {
    if (params.targetURL) void openTarget(params.targetURL);
    const handle = params.files.find((h): h is FileSystemFileHandle => h.kind === "file");
    if (handle) void handle.getFile().then(importZip, () => {});
  });
  navigator.serviceWorker?.addEventListener("message", (e: MessageEvent) => {
    if ((e.data as { type?: string } | null)?.type === "shared-files") void takeShared();
  });
  void takeShared();
}
