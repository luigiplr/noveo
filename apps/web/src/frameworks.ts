// The kinds of Node projects Noveo runs on Linux in the tab, besides Next.js (the disk's own
// starter): what each is called and how its dev server starts. The files a new project of it
// begins with are in src/frameworkFiles.ts, loaded only when one is made.
//
// Every dev server listens on 127.0.0.1:3000 with its base path at /preview: the preview's
// Service Worker sends /preview/* there over vsock, and its pages get a WebSocket into the guest
// (src/guestws.ts), so their hot reload works as Next's does. Their packages come from npm on the
// first start (the guest's registry proxy); each kind keeps its own node_modules (src/linux.ts).
//
// Pure data, with no imports.

/** Each dev server runs its tool on Bun: the disk has no Node (src/guestBun.ts holds the same path). */
const BUN = "/home/user/.local/share/bun/bun --bun";

export type NodeKind = "next" | "vite" | "static" | "astro" | "sveltekit" | "nuxt" | "react-router" | "expo";

export type Framework = {
  kind: NodeKind;
  label: string;
  hint: string;
  /** The dev server's command line in the project, on port 3000, under /preview. */
  dev: string;
  /** pgrep/pkill pattern for its process (a bracket keeps the pattern from matching itself). */
  process: string;
  /** Folders it makes that are never part of the project's files. */
  caches: string[];
};

const PORT = 3000;
const HOST = "127.0.0.1";

export const FRAMEWORKS: Record<Exclude<NodeKind, "next">, Framework> = {
  vite: {
    kind: "vite",
    label: "Vite + React",
    hint: "Fast React apps",
    dev: `${BUN} node_modules/.bin/vite --host ${HOST} --port ${PORT} --strictPort`,
    process: "bin/vit[e]",
    caches: [],
  },
  static: {
    kind: "static",
    label: "HTML",
    hint: "Plain pages",
    dev: `${BUN} node_modules/.bin/vite --host ${HOST} --port ${PORT} --strictPort`,
    process: "bin/vit[e]",
    caches: [],
  },
  astro: {
    kind: "astro",
    label: "Astro",
    hint: "Content sites",
    dev: `${BUN} node_modules/.bin/astro dev --host ${HOST} --port ${PORT}`,
    process: "bin/astr[o] dev",
    caches: [".astro"],
  },
  sveltekit: {
    kind: "sveltekit",
    label: "SvelteKit",
    hint: "Full-stack Svelte",
    dev: `${BUN} node_modules/.bin/vite dev --host ${HOST} --port ${PORT} --strictPort`,
    process: "bin/vit[e] dev",
    caches: [".svelte-kit"],
  },
  nuxt: {
    kind: "nuxt",
    label: "Nuxt",
    hint: "Full-stack Vue",
    dev: `${BUN} node_modules/.bin/nuxt dev --host ${HOST} --port ${PORT} --no-fork`,
    process: "bin/nux[t] dev",
    caches: [".nuxt", ".output", ".data"],
  },
  "react-router": {
    kind: "react-router",
    label: "React Router",
    hint: "Formerly Remix",
    dev: `${BUN} node_modules/.bin/react-router dev --host ${HOST} --port ${PORT} --strictPort`,
    process: "bin/react-route[r] dev",
    caches: [".react-router", "build"],
  },
  expo: {
    kind: "expo",
    label: "Expo",
    hint: "Mobile apps",
    // Metro serves the web build (react-native-web); its bundles and /hot are at the root, which
    // the preview routes too (METRO_ROOT, src/guestws.ts). --localhost binds 127.0.0.1, EXPO_OFFLINE
    // keeps Expo CLI off expo.dev, and two workers suit the guest's few CPUs. CI=1 is left out:
    // it would turn off watching, and with it live reload. Metro's transform cache goes in
    // node_modules (on the disk, moved with this kind's packages) rather than /tmp, so a later
    // visit's first bundle reuses it instead of transforming all ~900 modules again.
    dev: `env EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 EXPO_NO_GIT_STATUS=1 EXPO_METRO_CACHE_OUTPUT_DIR=node_modules/.cache/metro ${BUN} node_modules/.bin/expo start --localhost --port ${PORT} --max-workers 2`,
    process: "bin/exp[o] start",
    caches: [".expo", "dist", "web-build"],
  },
};

export const isFrameworkKind = (k: string | undefined): k is Exclude<NodeKind, "next"> => !!k && Object.hasOwn(FRAMEWORKS, k);
