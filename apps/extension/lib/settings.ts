// The extension's one setting and one count, in its own storage (shared by the popup and the background).
export type Settings = { enabled: boolean; requests: number };
const DEFAULTS: Settings = { enabled: true, requests: 0 };

export const settings = {
  async get(): Promise<Settings> {
    return { ...DEFAULTS, ...((await browser.storage.local.get(["enabled", "requests"])) as Partial<Settings>) };
  },
  set: (patch: Partial<Settings>) => browser.storage.local.set(patch),
  /** One more request made for Noveo. */
  async count() {
    const { requests } = await settings.get();
    await browser.storage.local.set({ requests: requests + 1 });
  },
  watch(listener: (s: Settings) => void) {
    const on = () => void settings.get().then(listener);
    browser.storage.onChanged.addListener(on);
    return () => browser.storage.onChanged.removeListener(on);
  },
};
