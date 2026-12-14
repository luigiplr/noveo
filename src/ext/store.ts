// Installed extensions, kept in this browser's IndexedDB (src/ui/kv.ts): each at one exact
// version, with the permissions and hosts the person granted, and whether it's on. The
// verified MCP server bundle is kept beside the list, so an extension starts without the
// network. An update that asks for more than was granted waits for a new grant: until then
// the installed version keeps running.
//
// The storage is passed in (createExtensionStore), so the rules run under `node --test`; the
// app uses extensionStore(), on the kv store.
import { requested, widened, type Grant, type Manifest } from "./manifest";
import type { VersionInfo } from "./catalog";

export type KV = {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
};

export type InstalledExtension = {
  name: string;
  version: string;
  integrity: string;
  manifest: Manifest;
  /** What the person allowed: never more than the manifest asks for. */
  grant: Grant;
  enabled: boolean;
  installedAt: number;
  updatedAt: number;
  /** A newer version that asks for more, waiting for the person's say-so. */
  pending?: { version: string; integrity: string; manifest: Manifest; asks: Grant };
};

/** What install and update are given: a checked version, and the bundle out of its verified tarball. */
export type Verified = Pick<VersionInfo, "name" | "version" | "integrity"> & { manifest: Manifest; bundle: Uint8Array | null };

const LIST = "ext.installed";
const bundleKey = (name: string, version: string) => `ext.bundle.${name}@${version}`;
/** An extension's own storage (the storage permission): one record under this key (./hostServer). */
export const storageKey = (name: string) => `ext.data.${name}`;

/** Only what was asked for can be granted. */
function clamp(grant: Grant, m: Manifest): Grant {
  const ask = requested(m);
  return { permissions: grant.permissions.filter((p) => ask.permissions.includes(p)), net: grant.net.filter((h) => ask.net.includes(h)) };
}

export function createExtensionStore(kv: KV, now: () => number = Date.now) {
  let cache: InstalledExtension[] | null = null;
  let version = 0;
  const listeners = new Set<() => void>();

  async function load(): Promise<InstalledExtension[]> {
    return (cache ??= (await kv.get<InstalledExtension[]>(LIST).catch(() => undefined)) ?? []);
  }
  async function save(next: InstalledExtension[]) {
    await kv.set(LIST, next);
    cache = next;
    version++;
    for (const l of listeners) l();
  }
  async function patch(name: string, fn: (e: InstalledExtension) => InstalledExtension) {
    const list = await load();
    if (!list.some((e) => e.name === name)) throw new Error(`${name} isn't installed.`);
    await save(list.map((e) => (e.name === name ? fn(e) : e)));
  }

  return {
    list: load,
    get: async (name: string) => (await load()).find((e) => e.name === name),
    subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
    version: () => version,

    /** Installs (or reinstalls) a verified version with what the person granted. */
    async install(v: Verified, grant: Grant): Promise<InstalledExtension> {
      if (v.manifest.noveo.main && !v.bundle) throw new Error(`${v.name}'s server bundle is missing.`);
      const list = await load();
      const had = list.find((e) => e.name === v.name);
      if (v.bundle) await kv.set(bundleKey(v.name, v.version), v.bundle);
      const entry: InstalledExtension = {
        name: v.name, version: v.version, integrity: v.integrity, manifest: v.manifest,
        grant: clamp(grant, v.manifest), enabled: true, installedAt: had?.installedAt ?? now(), updatedAt: now(),
      };
      await save([...list.filter((e) => e.name !== v.name), entry]);
      if (had && had.version !== v.version) await kv.del(bundleKey(had.name, had.version)).catch(() => {});
      return entry;
    },

    /**
     * Moves to a newer version. One that asks for nothing new is applied; one that asks for more
     * is kept as pending (returned as "needs-grant") until approve() is called with a grant.
     */
    async update(v: Verified): Promise<"updated" | "needs-grant"> {
      const e = (await load()).find((x) => x.name === v.name);
      if (!e) throw new Error(`${v.name} isn't installed.`);
      const asks = widened(e.grant, requested(v.manifest));
      if (asks.permissions.length || asks.net.length) {
        if (v.bundle) await kv.set(bundleKey(v.name, v.version), v.bundle);
        await patch(v.name, (x) => ({ ...x, pending: { version: v.version, integrity: v.integrity, manifest: v.manifest, asks } }));
        return "needs-grant";
      }
      // The grant carries over, trimmed to what the new version still asks for.
      await this.install(v, e.grant);
      return "updated";
    },

    /** Applies a pending update with the person's new grant. */
    async approve(name: string, grant: Grant): Promise<InstalledExtension> {
      const e = (await load()).find((x) => x.name === name);
      if (!e?.pending) throw new Error(`${name} has no update waiting.`);
      const p = e.pending;
      const bundle = p.manifest.noveo.main ? ((await kv.get<Uint8Array>(bundleKey(name, p.version))) ?? null) : null;
      return this.install({ name, version: p.version, integrity: p.integrity, manifest: p.manifest, bundle }, grant);
    },

    /** Turns down a pending update: the installed version stays. */
    async decline(name: string) {
      const e = (await load()).find((x) => x.name === name);
      if (!e?.pending) return;
      if (e.pending.version !== e.version) await kv.del(bundleKey(name, e.pending.version)).catch(() => {});
      await patch(name, ({ pending: _p, ...rest }) => rest);
    },

    setEnabled: (name: string, enabled: boolean) => patch(name, (e) => ({ ...e, enabled })),

    /** Takes back permissions or hosts. Granting more goes through install or approve. */
    revoke: (name: string, grant: Grant) =>
      patch(name, (e) => ({ ...e, grant: { permissions: e.grant.permissions.filter((p) => !grant.permissions.includes(p)), net: e.grant.net.filter((h) => !grant.net.includes(h)) } })),

    /** Removes it, its bundles and its own storage. */
    async uninstall(name: string) {
      const list = await load();
      const e = list.find((x) => x.name === name);
      if (!e) return;
      await save(list.filter((x) => x.name !== name));
      await Promise.all([
        kv.del(bundleKey(name, e.version)),
        e.pending ? kv.del(bundleKey(name, e.pending.version)) : null,
        kv.del(storageKey(name)),
      ].map((p) => p?.catch(() => {})));
    },

    /** The installed version's MCP server bundle. */
    bundle: async (name: string) => {
      const e = (await load()).find((x) => x.name === name);
      return e ? ((await kv.get<Uint8Array>(bundleKey(name, e.version))) ?? null) : null;
    },
  };
}

export type ExtensionStore = ReturnType<typeof createExtensionStore>;

let store: ExtensionStore | null = null;
/** The app's store, on this browser's IndexedDB. */
export async function extensionStore(): Promise<ExtensionStore> {
  if (!store) {
    const { kv } = await import("@/ui/kv");
    store ??= createExtensionStore(kv);
  }
  return store;
}
