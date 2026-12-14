// A typed registry keyed by string id: what Noveo ships registers here as built-ins, and an
// extension's contributions (src/ext/) register beside them under its own name. Deploy targets
// (src/deploy/targets.ts), backends (src/backend/registry.ts) and project kinds (src/kinds.ts)
// each have one. Import-free, so it runs under `node --test`.
//
// A small Map with listeners rather than a library: nothing off the shelf fits a few dozen
// entries read through useSyncExternalStore (subscribe + version).

/** Who added an entry: Noveo itself, or an installed extension by its npm name. */
export type Origin = { kind: "builtin" } | { kind: "extension"; pkg: string };

export const BUILTIN: Origin = Object.freeze({ kind: "builtin" });

export type Registered<T> = T & { id: string; origin: Origin };

export class Registry<T extends { id: string }> {
  readonly #items = new Map<string, Registered<T>>();
  readonly #listeners = new Set<() => void>();
  #version = 0;
  /** What an entry is, for messages ("deploy target"). */
  readonly what: string;

  constructor(what: string) {
    this.what = what;
  }

  /**
   * Adds an entry; returns a function that takes it out again. A built-in id can't be
   * replaced, and an extension can't take an id another one holds.
   */
  register(item: T, origin: Origin = BUILTIN): () => void {
    const had = this.#items.get(item.id);
    if (had) throw new Error(`There's already a ${this.what} called ${item.id}.`);
    const entry = Object.freeze({ ...item, origin }) as Registered<T>;
    this.#items.set(item.id, entry);
    this.#changed();
    return () => {
      if (this.#items.get(item.id) !== entry) return;
      this.#items.delete(item.id);
      this.#changed();
    };
  }

  /** Removes everything one extension added (on disable or uninstall). */
  unregisterFrom(pkg: string) {
    let any = false;
    for (const [id, e] of this.#items) if (e.origin.kind === "extension" && e.origin.pkg === pkg) { this.#items.delete(id); any = true; }
    if (any) this.#changed();
  }

  get(id: string): Registered<T> | undefined {
    return this.#items.get(id);
  }

  has(id: string): boolean {
    return this.#items.has(id);
  }

  /** Every entry, in the order they were registered (built-ins first, as they load first). */
  list(): Registered<T>[] {
    return [...this.#items.values()];
  }

  ids(): string[] {
    return [...this.#items.keys()];
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };

  /** Bumps on every change (a useSyncExternalStore snapshot). */
  version = () => this.#version;

  #changed() {
    this.#version++;
    for (const l of this.#listeners) l();
  }
}
