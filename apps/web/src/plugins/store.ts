// Installed packages, kept in this browser's IndexedDB (src/ui/kv.ts): each pinned to one
// source (npm:<name>@<version> or git:github.com/<owner>/<repo>@<sha>[/subdir]), with the parts
// it declares, the person's narrowing of them (Pi-style: omitted = all, [] = none, globs and
// `!globs`), the permissions and hosts they granted, and whether it's on. The verified
// extension bundles are kept beside the list, so a package starts without the network. An
// update that asks for more than was granted waits for a new grant; until then the installed
// version keeps running. Updates are explicit: nothing here moves a pin by itself. Beside the
// bundles are the other parts' files (skills, templates, prompts, themes), checked at install
// like the bundles and read from here by ./pluginSkills, ./templates, ./prompts and ./themes.
//
// The storage is passed in (createPluginStore), so the rules run under `node --test`; the
// app uses pluginStore(), on the kv store.
import { parseManifest, PART_KINDS, requested, widened, withPartKinds, type Grant, type Manifest } from "./manifest";
import { toolAssets, filesInParts } from "./partFiles";
import { selectParts, type PartFilter, type Parts } from "./parts";
import { formatSource, pluginId, parseSource, type Source } from "./source";

export type KV = {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
};

export type InstalledPlugin = {
  /** The package's id: its source without the pin (npm:noveo-fly). */
  id: string;
  /** The pinned source (npm:noveo-fly@1.2.0). */
  source: string;
  name: string;
  version: string;
  /** npm's dist.integrity, or the pinned commit for a git source. */
  integrity: string;
  manifest: Manifest;
  /** Every part the manifest declares, by kind. */
  parts: Parts;
  /** The person's narrowing of the parts; absent means all. */
  filter?: PartFilter;
  /** What the person allowed: never more than the manifest asks for. */
  grant: Grant;
  enabled: boolean;
  installedAt: number;
  updatedAt: number;
  /** A newer pin that asks for more, waiting for the person's say-so. */
  pending?: { source: string; version: string; integrity: string; manifest: Manifest; parts: Parts; asks: Grant };
};

/** What install and update are given: a checked, pinned package and its verified part files (extension bundles and the rest) by path. */
export type Verified = {
  source: Source;
  name: string;
  version: string;
  integrity: string;
  manifest: Manifest;
  parts: Parts;
  bundles: Record<string, Uint8Array>;
};

const LIST = "ext.installed";
const bundlesKey = (pinned: string) => `ext.bundles.${pinned}`;
/** A package's own storage (the storage permission): one record under this key (./hostServer). */
export const storageKey = (id: string) => `ext.data.${id}`;

/** Only what was asked for can be granted. */
function clamp(grant: Grant, m: Manifest): Grant {
  const ask = requested(m);
  return { permissions: grant.permissions.filter((p) => ask.permissions.includes(p)), net: grant.net.filter((h) => ask.net.includes(h)) };
}

function checkBundles(v: Verified) {
  const missing = v.parts.tools.filter((p) => !v.bundles[p]);
  if (missing.length) throw new Error(`${v.name} is missing ${missing.join(", ")}.`);
}

export function createPluginStore(kv: KV, now: () => number = Date.now) {
  let cache: InstalledPlugin[] | null = null;
  let version = 0;
  const listeners = new Set<() => void>();

  async function load(): Promise<InstalledPlugin[]> {
    return (cache ??= ((await kv.get<InstalledPlugin[]>(LIST).catch(() => undefined)) ?? []).map(withTodaysKinds));
  }
  async function save(next: InstalledPlugin[]) {
    await kv.set(LIST, next);
    cache = next;
    version++;
    for (const l of listeners) l();
  }
  async function patch(id: string, fn: (e: InstalledPlugin) => InstalledPlugin) {
    const list = await load();
    if (!list.some((e) => e.id === id)) throw new Error(`${id} isn't installed.`);
    await save(list.map((e) => (e.id === id ? fn(e) : e)));
  }
  const find = async (id: string) => (await load()).find((e) => e.id === id);

  const store = {
    list: load,
    get: find,
    subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
    version: () => version,

    /** Installs (or reinstalls) a verified, pinned package with what the person granted. */
    async install(v: Verified, grant: Grant, filter?: PartFilter): Promise<InstalledPlugin> {
      checkBundles(v);
      const id = pluginId(v.source);
      const pinned = formatSource(v.source);
      const list = await load();
      const had = list.find((e) => e.id === id);
      await kv.set(bundlesKey(pinned), v.bundles);
      const entry: InstalledPlugin = {
        id, source: pinned, name: v.name, version: v.version, integrity: v.integrity, manifest: v.manifest, parts: v.parts,
        ...(filter ?? had?.filter ? { filter: filter ?? had?.filter } : {}),
        grant: clamp(grant, v.manifest), enabled: had?.enabled ?? true, installedAt: had?.installedAt ?? now(), updatedAt: now(),
      };
      await save([...list.filter((e) => e.id !== id), entry]);
      if (had && had.source !== pinned) await kv.del(bundlesKey(had.source)).catch(() => {});
      return entry;
    },

    /**
     * Moves to a new pin. One that asks for nothing new is applied; one that asks for more is
     * kept as pending ("needs-grant") until approve() is called with a grant.
     */
    async update(v: Verified): Promise<"updated" | "needs-grant"> {
      checkBundles(v);
      const id = pluginId(v.source);
      const e = await find(id);
      if (!e) throw new Error(`${id} isn't installed.`);
      const asks = widened(e.grant, requested(v.manifest));
      if (asks.permissions.length || asks.net.length) {
        const pinned = formatSource(v.source);
        await kv.set(bundlesKey(pinned), v.bundles);
        await patch(id, (x) => ({ ...x, pending: { source: pinned, version: v.version, integrity: v.integrity, manifest: v.manifest, parts: v.parts, asks } }));
        return "needs-grant";
      }
      // The grant carries over, trimmed to what the new version still asks for.
      await store.install(v, e.grant);
      return "updated";
    },

    /** Applies a pending update with the person's new grant. */
    async approve(id: string, grant: Grant): Promise<InstalledPlugin> {
      const e = await find(id);
      if (!e?.pending) throw new Error(`${id} has no update waiting.`);
      const p = e.pending;

      const source = parseSource(p.source, { pinned: true });
      if (!source) throw new Error(`${p.source} isn't a pinned source.`);
      const bundles = (await kv.get<Record<string, Uint8Array>>(bundlesKey(p.source))) ?? {};
      return store.install({ source, name: e.name, version: p.version, integrity: p.integrity, manifest: p.manifest, parts: p.parts, bundles }, grant);
    },

    /** Turns down a pending update: the installed version stays. */
    async decline(id: string) {
      const e = await find(id);
      if (!e?.pending) return;
      if (e.pending.source !== e.source) await kv.del(bundlesKey(e.pending.source)).catch(() => {});
      await patch(id, ({ pending: _p, ...rest }) => rest);
    },

    setEnabled: (id: string, enabled: boolean) => patch(id, (e) => ({ ...e, enabled })),

    /** Narrows which parts are on (undefined: all of them). Only ever narrows what's declared. */
    setFilter: (id: string, filter: PartFilter | undefined) => patch(id, ({ filter: _f, ...e }) => (filter ? { ...e, filter } : e)),

    /** The parts that are on. */
    activeParts: (e: InstalledPlugin): Parts => selectParts(e.parts, e.filter),

    /** Takes back permissions or hosts. Granting more goes through install or approve. */
    revoke: (id: string, grant: Grant) =>
      patch(id, (e) => ({ ...e, grant: { permissions: e.grant.permissions.filter((p) => !grant.permissions.includes(p)), net: e.grant.net.filter((h) => !grant.net.includes(h)) } })),

    /** Removes it, its bundles and its own storage. */
    async uninstall(id: string) {
      const list = await load();
      const e = list.find((x) => x.id === id);
      if (!e) return;
      await save(list.filter((x) => x.id !== id));
      const keys = [bundlesKey(e.source), ...(e.pending ? [bundlesKey(e.pending.source)] : []), storageKey(id)];
      await Promise.all(keys.map((k) => kv.del(k).catch(() => {})));
    },

    /** The installed version's extension bundles that are on, by path. */
    async bundles(id: string): Promise<Record<string, Uint8Array>> {
      const e = await find(id);
      if (!e) return {};
      const all = (await kv.get<Record<string, Uint8Array>>(bundlesKey(e.source))) ?? {};
      return Object.fromEntries(store.activeParts(e).tools.filter((p) => all[p]).map((p) => [p, all[p]!]));
    },

    /** The WebAssembly an extension entry ships, by path relative to its folder (./host.ts serves it to the frame). */
    async assets(id: string, entry: string): Promise<Record<string, Uint8Array>> {
      const e = await find(id);
      if (!e) return {};
      return toolAssets(entry, (await kv.get<Record<string, Uint8Array>>(bundlesKey(e.source))) ?? {});
    },

    /** The installed version's verified files for every part that is on, by path. */
    async files(id: string): Promise<Record<string, Uint8Array>> {
      const e = await find(id);
      if (!e) return {};
      return filesInParts(store.activeParts(e), (await kv.get<Record<string, Uint8Array>>(bundlesKey(e.source))) ?? {});
    },
  };
  return store;
}

export type PluginStore = ReturnType<typeof createPluginStore>;

/** Parts keyed by today's kinds, every kind present. */
const partsOf = (p: Record<string, string[]>): Parts => {
  const n = withPartKinds(p);
  return Object.fromEntries(PART_KINDS.map((k) => [k, n[k] ?? []])) as Parts;
};
const manifestOf = (m: Manifest): Manifest => { const r = parseManifest(m); return r.ok ? r.manifest : m; };

/** A plugin saved before 1.1 (extensions, prompts, themes), read with today's kinds. */
function withTodaysKinds(e: InstalledPlugin): InstalledPlugin {
  return {
    ...e,
    manifest: manifestOf(e.manifest),
    parts: partsOf(e.parts),
    ...(e.filter ? { filter: withPartKinds(e.filter) } : {}),
    ...(e.pending ? { pending: { ...e.pending, manifest: manifestOf(e.pending.manifest), parts: partsOf(e.pending.parts) } } : {}),
  };
}

let store: PluginStore | null = null;
/** The app's store, on this browser's IndexedDB. */
export async function pluginStore(): Promise<PluginStore> {
  if (!store) {
    const { kv } = await import("@/ui/kv");
    store ??= createPluginStore(kv);
  }
  return store;
}
