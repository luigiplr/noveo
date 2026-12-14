// The kinds of Node projects Noveo runs on Linux in the tab, besides Next.js (the disk's own
// starter): how each one's dev server starts, and the files a new project of it begins with.
//
// Every dev server listens on 127.0.0.1:3000 with its base path at /preview: the preview's
// Service Worker sends /preview/* there over vsock, and its pages get a WebSocket into the guest
// (src/guestws.ts), so their hot reload works as Next's does. Their packages come from npm on the
// first start (the guest's registry proxy); each kind keeps its own node_modules (src/linux.ts).
//
// Pure data: no imports, so scripts/frameworks.test.mjs can write each starter out and run it.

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
  /** The new project's files, by path. */
  files: (name: string) => Record<string, string>;
};

const PORT = 3000;
const HOST = "127.0.0.1";

/** Exact versions, each at least two weeks old when pinned (AGENTS.md); all on Vite 8. */
const V = {
  vite: "8.4.0",
  pluginReact: "6.3.0",
  react: "19.3.1",
  tailwind: "4.3.5",
  astro: "7.4.13",
  kit: "3.4.1",
  svelte: "5.59.2",
  pluginSvelte: "7.3.2",
  adapterStatic: "4.0.1",
  nuxt: "4.7.0",
  vue: "3.5.46",
  vueRouter: "5.5.3",
  reactRouter: "8.5.3",
  isbot: "5.2.4",
  // Expo SDK 58: the versions expo@58.1.0's bundledNativeModules.json asks for.
  expo: "58.1.0",
  expoRouter: "58.0.33",
  expoReact: "19.3.0",
  reactNative: "0.88.1",
  reactNativeWeb: "0.21.4",
  metroRuntime: "58.0.17",
  safeArea: "5.11.1",
  screens: "4.30.1",
  expoLinking: "58.0.17",
  expoConstants: "58.0.16",
  expoStatusBar: "58.0.5",
};

const slug = (name: string) => name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "app";
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function pkg(name: string, scripts: Record<string, string>, dependencies: Record<string, string>, devDependencies: Record<string, string> = {}) {
  return JSON.stringify({ name: slug(name), private: true, type: "module", scripts, dependencies, devDependencies }, null, 2) + "\n";
}

/** The same small page in every starter, so a new project shows something real. */
const TW_CSS = `@import "tailwindcss";\n`;
const HERO = (name: string) => ({
  wrap: "min-h-screen grid place-items-center bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100",
  title: esc(name),
  line: "Edit the files and this page updates.",
});

function agentsMd(name: string, what: string, notes: string[]): string {
  return `# ${name}

This project is ${what}.

- The preview runs its dev server in this tab's Linux, on port ${PORT} under the base path \`/preview\`.
  Keep that base path in the config, or the preview can't reach the app.
- Links and assets go through the framework's base-path helpers, never a bare \`/\`.
${notes.map((n) => `- ${n}`).join("\n")}
`;
}

const GITIGNORE = (extra: string[]) => ["node_modules/", "dist/", ".env*.local", ...extra].join("\n") + "\n";

export const FRAMEWORKS: Record<Exclude<NodeKind, "next">, Framework> = {
  vite: {
    kind: "vite",
    label: "Vite + React",
    hint: "Fast React apps",
    dev: `node_modules/.bin/vite --host ${HOST} --port ${PORT} --strictPort`,
    process: "bin/vit[e]",
    caches: [],
    files: (name) => {
      const h = HERO(name);
      return {
        "package.json": pkg(name, { dev: "vite", build: "vite build", preview: "vite preview" },
          { react: V.react, "react-dom": V.react },
          { vite: V.vite, "@vitejs/plugin-react": V.pluginReact, tailwindcss: V.tailwind, "@tailwindcss/vite": V.tailwind }),
        "vite.config.js": `import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Noveo's preview reaches this server at /preview on port ${PORT}: keep base and server as they are.
export default defineConfig({
  base: "/preview/",
  plugins: [react(), tailwindcss()],
  server: { host: "${HOST}", port: ${PORT}, strictPort: true },
});
`,
        "index.html": `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${h.title}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
`,
        "src/main.jsx": `import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./index.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
`,
        "src/App.jsx": `export default function App() {
  return (
    <main className="${h.wrap}">
      <div className="text-center">
        <h1 className="text-3xl font-semibold tracking-tight">${h.title}</h1>
        <p className="mt-2 text-zinc-500">${h.line}</p>
      </div>
    </main>
  );
}
`,
        "src/index.css": TW_CSS,
        ".gitignore": GITIGNORE([]),
        "AGENTS.md": agentsMd(name, "a React single-page app built with Vite", ["Components live in `src/`; `src/main.jsx` mounts the app.", "Styling is Tailwind CSS 4 (`src/index.css`)."]),
      };
    },
  },
  static: {
    kind: "static",
    label: "HTML",
    hint: "Plain pages",
    dev: `node_modules/.bin/vite --host ${HOST} --port ${PORT} --strictPort`,
    process: "bin/vit[e]",
    caches: [],
    files: (name) => {
      const h = HERO(name);
      return {
        "package.json": pkg(name, { dev: "vite", build: "vite build" }, {}, { vite: V.vite, tailwindcss: V.tailwind, "@tailwindcss/vite": V.tailwind }),
        "vite.config.js": `import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";

// Noveo's preview reaches this server at /preview on port ${PORT}: keep base and server as they are.
export default defineConfig({
  base: "/preview/",
  plugins: [tailwindcss()],
  server: { host: "${HOST}", port: ${PORT}, strictPort: true },
});
`,
        "index.html": `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${h.title}</title>
    <link rel="stylesheet" href="/style.css" />
  </head>
  <body class="${h.wrap}">
    <main class="text-center">
      <h1 class="text-3xl font-semibold tracking-tight">${h.title}</h1>
      <p class="mt-2 text-zinc-500">${h.line}</p>
    </main>
    <script type="module" src="/main.js"></script>
  </body>
</html>
`,
        "style.css": TW_CSS,
        "main.js": `// Scripts for the page go here.\n`,
        ".gitignore": GITIGNORE([]),
        "AGENTS.md": agentsMd(name, "a plain HTML site with Tailwind CSS, served by Vite", ["Each page is an `.html` file at the root; add pages to `vite.config.js`'s `build.rollupOptions.input` when building.", "Styling is Tailwind CSS 4 (`style.css`)."]),
      };
    },
  },
  astro: {
    kind: "astro",
    label: "Astro",
    hint: "Content sites",
    dev: `node_modules/.bin/astro dev --host ${HOST} --port ${PORT}`,
    process: "bin/astr[o] dev",
    caches: [".astro"],
    files: (name) => {
      const h = HERO(name);
      return {
        "package.json": pkg(name, { dev: "astro dev", build: "astro build", preview: "astro preview" },
          { astro: V.astro }, { tailwindcss: V.tailwind, "@tailwindcss/vite": V.tailwind }),
        "astro.config.mjs": `import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";

// Noveo's preview reaches this server at /preview on port ${PORT}: keep base and server as they are.
export default defineConfig({
  base: "/preview",
  server: { host: "${HOST}", port: ${PORT} },
  devToolbar: { enabled: false },
  vite: { plugins: [tailwindcss()] },
});
`,
        "src/styles/global.css": TW_CSS,
        "src/layouts/Layout.astro": `---
import "../styles/global.css";
const { title } = Astro.props;
---
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>{title}</title>
  </head>
  <body>
    <slot />
  </body>
</html>
`,
        "src/pages/index.astro": `---
import Layout from "../layouts/Layout.astro";
---
<Layout title="${h.title}">
  <main class="${h.wrap}">
    <div class="text-center">
      <h1 class="text-3xl font-semibold tracking-tight">${h.title}</h1>
      <p class="mt-2 text-zinc-500">${h.line}</p>
    </div>
  </main>
</Layout>
`,
        ".gitignore": GITIGNORE([".astro/"]),
        "AGENTS.md": agentsMd(name, "an Astro site", ["Pages are `src/pages/*.astro`; shared markup is in `src/layouts/`.", "Build links with `import.meta.env.BASE_URL` so they keep `/preview`.", "Styling is Tailwind CSS 4 (`src/styles/global.css`)."]),
      };
    },
  },
  sveltekit: {
    kind: "sveltekit",
    label: "SvelteKit",
    hint: "Full-stack Svelte",
    dev: `node_modules/.bin/vite dev --host ${HOST} --port ${PORT} --strictPort`,
    process: "bin/vit[e] dev",
    caches: [".svelte-kit"],
    files: (name) => {
      const h = HERO(name);
      return {
        "package.json": pkg(name, { dev: "vite dev", build: "vite build", preview: "vite preview" }, {},
          { "@sveltejs/kit": V.kit, "@sveltejs/adapter-static": V.adapterStatic, "@sveltejs/vite-plugin-svelte": V.pluginSvelte, svelte: V.svelte, vite: V.vite, tailwindcss: V.tailwind, "@tailwindcss/vite": V.tailwind }),
        "vite.config.js": `import adapter from "@sveltejs/adapter-static";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

// Noveo's preview reaches this app at /preview on port ${PORT}: keep paths.base and server as they are.
export default defineConfig({
  plugins: [tailwindcss(), sveltekit({ adapter: adapter({ fallback: "index.html" }), paths: { base: "/preview" } })],
  server: { host: "${HOST}", port: ${PORT}, strictPort: true },
});
`,
        "src/app.html": `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    %sveltekit.head%
  </head>
  <body data-sveltekit-preload-data="hover">
    <div style="display: contents">%sveltekit.body%</div>
  </body>
</html>
`,
        "src/app.css": TW_CSS,
        "src/routes/+layout.svelte": `<script>
  import "../app.css";
  let { children } = $props();
</script>

{@render children()}
`,
        "src/routes/+page.svelte": `<svelte:head><title>${h.title}</title></svelte:head>

<main class="${h.wrap}">
  <div class="text-center">
    <h1 class="text-3xl font-semibold tracking-tight">${h.title}</h1>
    <p class="mt-2 text-zinc-500">${h.line}</p>
  </div>
</main>
`,
        ".gitignore": GITIGNORE([".svelte-kit/", "build/"]),
        "AGENTS.md": agentsMd(name, "a SvelteKit app (Svelte 5, runes)", ["Routes are `src/routes/**/+page.svelte`; server code goes in `+page.server.js` or `+server.js`.", "Build links with `base` from `$app/paths` so they keep `/preview`.", "Styling is Tailwind CSS 4 (`src/app.css`)."]),
      };
    },
  },
  nuxt: {
    kind: "nuxt",
    label: "Nuxt",
    hint: "Full-stack Vue",
    dev: `node_modules/.bin/nuxt dev --host ${HOST} --port ${PORT} --no-fork`,
    process: "bin/nux[t] dev",
    caches: [".nuxt", ".output", ".data"],
    files: (name) => {
      const h = HERO(name);
      return {
        "package.json": pkg(name, { dev: "nuxt dev", build: "nuxt build", postinstall: "nuxt prepare" },
          { nuxt: V.nuxt, vue: V.vue, "vue-router": V.vueRouter }, { tailwindcss: V.tailwind, "@tailwindcss/vite": V.tailwind }),
        "nuxt.config.ts": `import tailwindcss from "@tailwindcss/vite";

// Noveo's preview reaches this server at /preview on port ${PORT}: keep baseURL and devServer as they are.
export default defineNuxtConfig({
  compatibilityDate: "2026-11-01",
  app: { baseURL: "/preview/" },
  devServer: { host: "${HOST}", port: ${PORT} },
  devtools: { enabled: false },
  telemetry: false,
  css: ["~/assets/css/main.css"],
  vite: { plugins: [tailwindcss()] },
});
`,
        "app/app.vue": `<template>
  <main class="${h.wrap}">
    <div class="text-center">
      <h1 class="text-3xl font-semibold tracking-tight">${h.title}</h1>
      <p class="mt-2 text-zinc-500">${h.line}</p>
    </div>
  </main>
</template>
`,
        "app/assets/css/main.css": TW_CSS,
        ".gitignore": GITIGNORE([".nuxt/", ".output/", ".data/"]),
        "AGENTS.md": agentsMd(name, "a Nuxt 4 app (Vue 3)", ["App code is under `app/` (`app/app.vue`, `app/pages/` for routes); server routes under `server/`.", "Use `<NuxtLink>` and `useRuntimeConfig().app.baseURL` so links keep `/preview`.", "Styling is Tailwind CSS 4 (`app/assets/css/main.css`)."]),
      };
    },
  },
  "react-router": {
    kind: "react-router",
    label: "React Router",
    hint: "Formerly Remix",
    dev: `node_modules/.bin/react-router dev --host ${HOST} --port ${PORT} --strictPort`,
    process: "bin/react-route[r] dev",
    caches: [".react-router", "build"],
    files: (name) => {
      const h = HERO(name);
      return {
        "package.json": pkg(name, { dev: "react-router dev", build: "react-router build", start: "react-router-serve ./build/server/index.js" },
          { "react-router": V.reactRouter, "@react-router/node": V.reactRouter, "@react-router/serve": V.reactRouter, react: V.react, "react-dom": V.react, isbot: V.isbot },
          { "@react-router/dev": V.reactRouter, vite: V.vite, tailwindcss: V.tailwind, "@tailwindcss/vite": V.tailwind }),
        "react-router.config.js": `/** @type {import('@react-router/dev/config').Config} */
export default {
  ssr: true,
  // Noveo's preview reaches this app at /preview: keep the basename (and vite's base).
  basename: "/preview/",
};
`,
        "vite.config.js": `import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

// Noveo's preview reaches this server at /preview on port ${PORT}: keep base and server as they are.
export default defineConfig({
  base: "/preview/",
  plugins: [tailwindcss(), reactRouter()],
  server: { host: "${HOST}", port: ${PORT}, strictPort: true },
});
`,
        "app/root.jsx": `import { Links, Meta, Outlet, Scripts, ScrollRestoration } from "react-router";
import "./app.css";

export function Layout({ children }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}
`,
        "app/routes.js": `import { index } from "@react-router/dev/routes";

export default [index("routes/home.jsx")];
`,
        "app/routes/home.jsx": `export function meta() {
  return [{ title: ${JSON.stringify(name)} }];
}

export default function Home() {
  return (
    <main className="${h.wrap}">
      <div className="text-center">
        <h1 className="text-3xl font-semibold tracking-tight">${h.title}</h1>
        <p className="mt-2 text-zinc-500">${h.line}</p>
      </div>
    </main>
  );
}
`,
        "app/app.css": TW_CSS,
        ".gitignore": GITIGNORE([".react-router/", "build/"]),
        "AGENTS.md": agentsMd(name, "a React Router app in framework mode (server rendering, loaders and actions)", ["Routes are listed in `app/routes.js` and live in `app/routes/`; `app/root.jsx` is the document.", "Use `<Link>` from react-router so links keep the `/preview` basename.", "Styling is Tailwind CSS 4 (`app/app.css`)."]),
      };
    },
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
    dev: `env EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 EXPO_NO_GIT_STATUS=1 EXPO_METRO_CACHE_OUTPUT_DIR=node_modules/.cache/metro node_modules/.bin/expo start --localhost --port ${PORT} --max-workers 2`,
    process: "bin/exp[o] start",
    caches: [".expo", "dist", "web-build"],
    files: (name) => {
      const h = HERO(name);
      return {
        "package.json": JSON.stringify({
          name: slug(name), private: true, main: "expo-router/entry",
          scripts: { dev: "expo start", web: "expo start --web", build: "expo export --platform web" },
          dependencies: {
            expo: V.expo, "expo-router": V.expoRouter, "expo-linking": V.expoLinking, "expo-constants": V.expoConstants, "expo-status-bar": V.expoStatusBar,
            react: V.expoReact, "react-dom": V.expoReact, "react-native": V.reactNative, "react-native-web": V.reactNativeWeb,
            "@expo/metro-runtime": V.metroRuntime, "react-native-safe-area-context": V.safeArea, "react-native-screens": V.screens,
          },
        }, null, 2) + "\n",
        "app.json": JSON.stringify({
          expo: {
            name, slug: slug(name), scheme: slug(name), version: "1.0.0", orientation: "portrait", userInterfaceStyle: "automatic",
            web: { bundler: "metro", output: "single" },
            plugins: ["expo-router"],
            // Noveo's preview reaches Metro at /preview on port 3000: keep baseUrl as it is.
            experiments: { baseUrl: "/preview", typedRoutes: false },
          },
        }, null, 2) + "\n",
        // Expo Router strips experiments.baseUrl from the URL (and adds it to links) only in
        // production builds; in development it expects the app at the root. The preview serves it
        // at /preview, so this turns those two guards on in development too. If a later Expo
        // renames them, the replacement finds nothing and the app is as Expo ships it.
        "metro.config.js": `const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
// Noveo's preview serves the app at /preview: see metro.transformer.js.
process.env.NOVEO_UPSTREAM_TRANSFORMER = config.transformer.babelTransformerPath;
config.transformer.babelTransformerPath = require.resolve("./metro.transformer.js");

module.exports = config;
`,
        "metro.transformer.js": `// Noveo's preview serves this app at /preview. Expo Router strips that base path from the URL,
// and adds it to links, only in production builds; this turns the same two guards on in
// development. Anything else goes to Expo's own transformer untouched.
const upstream = require(process.env.NOVEO_UPSTREAM_TRANSFORMER || "@expo/metro-config/babel-transformer");
const BASE_URL_GUARD = /process\\.env\\.NODE_ENV !== 'development'(\\)\\s*\\{\\s*if \\(baseUrl\\))/g;

module.exports = {
  ...upstream,
  transform(args) {
    if (/expo-router[\\\\/]build[\\\\/]fork[\\\\/]/.test(args.filename)) args = { ...args, src: args.src.replace(BASE_URL_GUARD, "true$1") };
    return upstream.transform(args);
  },
};
`,
        "app/_layout.jsx": `import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";

export default function RootLayout() {
  return (
    <>
      <Stack screenOptions={{ headerShown: false }} />
      <StatusBar style="auto" />
    </>
  );
}
`,
        "app/index.jsx": `import { StyleSheet, Text, View, useColorScheme } from "react-native";

export default function Home() {
  const dark = useColorScheme() === "dark";
  return (
    <View style={[styles.wrap, { backgroundColor: dark ? "#09090b" : "#ffffff" }]}>
      <Text style={[styles.title, { color: dark ? "#f4f4f5" : "#18181b" }]}>{${JSON.stringify(name)}}</Text>
      <Text style={styles.line}>${h.line}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  title: { fontSize: 30, fontWeight: "600", letterSpacing: -0.5, textAlign: "center" },
  line: { marginTop: 8, color: "#71717a", textAlign: "center" },
});
`,
        ".gitignore": GITIGNORE([".expo/", "web-build/", "ios/", "android/"]),
        "AGENTS.md": agentsMd(name, "an Expo app (React Native, Expo Router), previewed here as its web build", [
          "Screens are files in `app/` (Expo Router); `app/_layout.jsx` wraps them.",
          "Build UI from React Native components (`View`, `Text`, `Pressable`) and `StyleSheet`, never HTML tags, so it also runs on phones.",
          "Navigate with `<Link>` or `router` from expo-router so links keep `/preview`.",
          "Add Expo packages at the version Expo SDK 58 lists for them; native-only modules show nothing in the web preview.",
          "Builds for the App Store and Google Play run on EAS Build (`eas build`), from the user's own Expo account.",
        ]),
      };
    },
  },
};

export const nodeKinds = Object.keys(FRAMEWORKS) as Exclude<NodeKind, "next">[];
export const isFrameworkKind = (k: string | undefined): k is Exclude<NodeKind, "next"> => !!k && k in FRAMEWORKS;
