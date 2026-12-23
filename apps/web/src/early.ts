// The preview before Linux is up. A boot (or a snapshot restore) takes seconds; the open
// project's own files are already in OPFS (src/projects.ts), so the in-tab build
// (src/instant.ts) can run on them at once. The one thing it needs from the guest is
// node_modules: each live build's package reads are kept here, per baked disk, and the
// next visit builds from them. Anything missing and the build fails, so the boot screen
// shows as before; once Linux is up the live build takes over.
import { packagesRead, type Source } from "@/instant";
import { diskManifest } from "@/diskManifest";
import * as projects from "@/projects";
import { kv } from "@/ui/kv";

const KEY = "instant.packages";
// A Map goes into IndexedDB as it is (structured clone): no conversion either way.
type Saved = { disk: string; files: Map<string, string | null> };

/** The baked disk's version: its node_modules are what the cache holds. */
const diskVersion = async () => (await diskManifest())?.version ?? null;

// The read cache only grows (an entry is set once), so its size says whether there is anything
// new to keep, `bun add` included. Unchanged, a build costs a size compare here.
let savedSize = 0;
/** True once this visit has kept the packages (the idle build in factory.ts is then not needed). */
export const packagesKept = () => savedSize > 0;
/** Keeps the package files the live builds have read, for the next visit's early preview. */
export async function rememberPackages() {
  const files = packagesRead();
  if (files.size === savedSize) return;
  const version = await diskVersion();
  if (!version) return;
  const size = files.size;
  savedSize = size;
  await kv.set(KEY, { disk: version, files: new Map(files) } satisfies Saved).catch(() => { if (savedSize === size) savedSize = 0; });
}

/** A build source for the project's saved files and the kept packages, or null when either is missing. */
export async function earlySource(projectId: string): Promise<Source | null> {
  const [tar, saved, version] = await Promise.all([projects.loadFiles(projectId, 0).catch(() => null), kv.get<Saved>(KEY).catch(() => undefined), diskVersion()]);
  if (!tar || !(saved?.files instanceof Map) || !version || saved.disk !== version) return null;
  const { unpackTar } = await import("modern-tar");
  // Kept as bytes and decoded on read: the build opens only the files it imports.
  const own = new Map<string, Uint8Array>();
  for (const e of await unpackTar(tar)) {
    const path = e.header.name.replace(/^\.\//, "");
    if (e.header.type === "file" && e.data && !path.startsWith("node_modules/")) own.set(path, e.data);
  }
  const dec = new TextDecoder();
  const pkgs = saved.files;
  return {
    cachePackages: false,
    read: async (p) => {
      if (p.startsWith("node_modules/")) return pkgs.get(p) ?? null;
      const bytes = own.get(p);
      return bytes ? dec.decode(bytes) : null;
    },
    routeFiles: async () => [...own.keys()].filter((f) => f.startsWith("app/")),
  };
}
