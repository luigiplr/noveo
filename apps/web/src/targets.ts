// What the agents need to know about each kind of project (src/kinds.ts): how its code is laid
// out, how to see it run, which guides fit it, and which docs servers are worth connecting.
// The chat agent's prompt is built from this (src/agentPrompt.ts), the guides index is
// filtered by it (src/skillsCatalog.ts), and Settings → Connections suggests its servers.
//
// Pure data: no imports, so scripts/targets.test.mjs can read it under plain Node.

export type TargetKind = "next" | "vite" | "static" | "astro" | "sveltekit" | "nuxt" | "react-router" | "expo" | "wordpress";

/** A docs MCP server for a kind. Each was checked to answer `initialize` (2026-12-13). */
export type SuggestedConnection = {
  name: string;
  url: string;
  auth: "none" | "oauth";
  /** One short line for Settings → Connections. */
  hint: string;
};

export type Target = {
  kind: TargetKind;
  /** The chat agent's first line: what it builds. */
  intro: string;
  /** Environment lines that hold only for this kind (the shared ones are in src/agentPrompt.ts). */
  env: string[];
  /** How to see a change work: the loop's check step. */
  check: string;
  /** Whether the v0id-browser tools and design_review can see the panel (not across origins). */
  browse: boolean;
  /**
   * Where download_image and generate_image save (relative to the app; null: the agent names a
   * folder each time), and how to use a saved file, with {path} for its path in the app.
   */
  images: { dir: string | null; use: string };
  /** search_docs's sources for this kind (src/mcp/docs-manifest.json), searched when no source is named. */
  docs: string[];
  /** This kind's own guide (packages/guest/skills/<guide>): where its docs are, its conventions and traps. */
  guide: string;
  /** Built-in guides (packages/guest/skills/<id>) that fit this kind. Guides the user added always show. */
  guides: string[];
  connections: SuggestedConnection[];
};

// Guides every web kind can use; Expo's screens are React Native, so the web checklists don't fit it.
const DESIGN = ["design", "frontend-design", "web-design-guidelines"];

const NODE_CHECK = "call check_preview (pass path for another route). Fix every build or runtime error it reports.";

const SVELTE: SuggestedConnection = { name: "Svelte docs", url: "https://mcp.svelte.dev/mcp", auth: "none", hint: "Svelte and SvelteKit docs, and a code checker" };
const EXPO: SuggestedConnection = { name: "Expo", url: "https://mcp.expo.dev/mcp", auth: "oauth", hint: "Expo docs and your EAS builds, with your Expo account" };

export const TARGETS: Record<TargetKind, Target> = {
  next: {
    kind: "next",
    intro: "You build a Next.js app for the person in this chat.",
    env: [], // Next.js keeps its own lines (FULL and INSTANT in src/agentPrompt.ts).
    check: NODE_CHECK,
    browse: true,
    images: { dir: "public/images", use: "import it rather than writing the URL (the preview runs under a base path): import img from \"@/{path}\"; then <Image src={img} alt=\"…\" /> (next/image) or <img src={img.src} alt=\"…\" />." },
    docs: ["nextjs", "react", "shadcn", "radix", "drizzle", "supabase", "tailwind"],
    guide: "nextjs",
    guides: [...DESIGN, "nextjs", "vercel-react-best-practices", "database"],
    connections: [],
  },
  vite: {
    kind: "vite",
    intro: "You build a React single-page app (Vite) for the person in this chat.",
    env: [
      "Project: /home/user/app, Vite 8 with React 19, JavaScript (.jsx). Components in src/, mounted by src/main.jsx. Tool paths are relative to it.",
      "Client only: no server code. Keep state in React or localStorage; call outside APIs with fetch.",
      "Style with Tailwind CSS v4 (src/index.css; theme tokens with @theme). Keep base: \"/preview/\" and server in vite.config.js.",
    ],
    check: NODE_CHECK,
    browse: true,
    images: { dir: "src/assets/images", use: "import it with a path relative to the file that uses it (import hero from \"./assets/images/…\"), then <img src={hero} alt=\"…\" />. Vite adds the base path." },
    docs: ["vite", "react", "shadcn", "tailwind"],
    guide: "vite",
    guides: [...DESIGN, "vite", "antfu-vite", "vercel-react-best-practices", "sqlite"],
    connections: [],
  },
  static: {
    kind: "static",
    intro: "You build a plain HTML site for the person in this chat.",
    env: [
      "Project: /home/user/app, plain HTML, CSS and JavaScript served by Vite 8. Each page is an .html file at the root; scripts are ES modules. Tool paths are relative to it.",
      "No framework and no server code. Keep it that way unless the person asks for more.",
      "Style with Tailwind CSS v4 (style.css; theme tokens with @theme). Keep base: \"/preview/\" and server in vite.config.js.",
    ],
    check: NODE_CHECK,
    browse: true,
    images: { dir: "public/images", use: "refer to it relative to the page, without a leading slash: <img src=\"{url}\" alt=\"…\">, so the base path holds." },
    docs: ["vite", "tailwind"],
    guide: "vite",
    guides: [...DESIGN, "vite", "antfu-vite", "sqlite"],
    connections: [],
  },
  astro: {
    kind: "astro",
    intro: "You build an Astro site for the person in this chat.",
    env: [
      "Project: /home/user/app, Astro 7. Pages in src/pages/*.astro, layouts in src/layouts/. Tool paths are relative to it.",
      "Pages render on the server and ship no JavaScript by default; add a framework integration only when a part must be interactive.",
      "Build links with import.meta.env.BASE_URL so they keep /preview. Style with Tailwind CSS v4 (src/styles/global.css). Keep base and server in astro.config.mjs.",
    ],
    check: NODE_CHECK,
    browse: true,
    images: { dir: "src/assets/images", use: "import it with a path relative to the page or component (import hero from \"../assets/images/…\"), then <Image src={hero} alt=\"…\" /> from astro:assets." },
    docs: ["astro", "tailwind", "drizzle"],
    guide: "astro",
    guides: [...DESIGN, "astro", "database"],
    connections: [], // search_docs has Astro's docs; its docs server needs the extension or Relay
  },
  sveltekit: {
    kind: "sveltekit",
    intro: "You build a SvelteKit app (Svelte 5) for the person in this chat.",
    env: [
      "Project: /home/user/app, SvelteKit 3 with Svelte 5 runes ($state, $derived, $props), JavaScript. Routes in src/routes/**/+page.svelte. Tool paths are relative to it.",
      "Server code goes in +page.server.js (load, actions) and +server.js; never import it from a component.",
      "Build links with base from $app/paths so they keep /preview. Style with Tailwind CSS v4 (src/app.css). Keep paths.base and server in vite.config.js.",
    ],
    check: NODE_CHECK,
    browse: true,
    images: { dir: "src/lib/images", use: "import it: import hero from \"$lib/images/…\"; then <img src={hero} alt=\"…\" />. Vite adds the base path." },
    docs: ["svelte", "sveltekit", "tailwind", "drizzle"],
    guide: "sveltekit",
    guides: [...DESIGN, "sveltekit", "svelte-core-bestpractices", "database"],
    connections: [SVELTE],
  },
  nuxt: {
    kind: "nuxt",
    intro: "You build a Nuxt app (Vue 3) for the person in this chat.",
    env: [
      "Project: /home/user/app, Nuxt 4 with Vue 3 (<script setup>). App code in app/ (app/pages/ for routes, app/components/ auto-imported); server routes in server/api/. Tool paths are relative to it.",
      "Use <NuxtLink> so links keep /preview. Style with Tailwind CSS v4 (app/assets/css/main.css). Keep app.baseURL and devServer in nuxt.config.ts.",
    ],
    check: NODE_CHECK,
    browse: true,
    images: { dir: "app/assets/images", use: "import it in <script setup>: import hero from \"~/assets/images/…\"; then <img :src=\"hero\" alt=\"…\" />." },
    docs: ["nuxt", "tailwind", "drizzle"],
    guide: "nuxt",
    guides: [...DESIGN, "nuxt", "antfu-nuxt", "vue", "database"],
    connections: [],
  },
  "react-router": {
    kind: "react-router",
    intro: "You build a React Router app (framework mode, formerly Remix) for the person in this chat.",
    env: [
      "Project: /home/user/app, React Router 8 in framework mode with React 19, JavaScript (.jsx). Routes are listed in app/routes.js and live in app/routes/; app/root.jsx is the document. Tool paths are relative to it.",
      "Data loads in each route's loader and changes in its action (both run on the server); components read them with the route's props.",
      "Use <Link> and <Form> from react-router so links keep /preview. Style with Tailwind CSS v4 (app/app.css). Keep basename in react-router.config.js and base in vite.config.js.",
    ],
    check: NODE_CHECK,
    browse: true,
    images: { dir: "app/assets/images", use: "import it with a path relative to the route (import hero from \"../assets/images/…\"), then <img src={hero} alt=\"…\" />. Vite adds the base path." },
    docs: ["react-router", "react", "shadcn", "tailwind", "drizzle"],
    guide: "react-router",
    guides: [...DESIGN, "react-router", "vercel-react-best-practices", "database"],
    connections: [],
  },
  expo: {
    kind: "expo",
    intro: "You build an Expo app (React Native) for the person in this chat. The panel shows its web build; the same code runs on phones.",
    env: [
      "Project: /home/user/app, Expo SDK 58 with Expo Router and React Native 0.88, JavaScript (.jsx). Screens are files in app/; app/_layout.jsx wraps them. Tool paths are relative to it.",
      "Use native UI, never look-alikes: Stack header titles (not a title Text), NativeTabs from expo-router/unstable-native-tabs (not a hand-made tab bar), and @expo/ui's universal components inside <Host> for sheets, switches, pickers, sliders and settings rows (BottomSheet, Switch, Picker, Slider, List). They are SwiftUI on iOS and Compose on Android; the panel shows their web versions.",
      "Everything else is React Native (View, Text, Pressable, ScrollView, TextInput), never HTML tags or CSS files. Icons: SymbolView from expo-symbols; a NativeTabs icon takes sf and md. Navigate with Link or router from expo-router.",
      "Add Expo packages at the version SDK 58 lists for them. Native-only modules (camera, sensors) show nothing in the web panel: guard them with Platform.OS and say so.",
      "Metro bundles the app; its first bundle after a start takes a while.",
    ],
    check: NODE_CHECK,
    browse: true,
    images: { dir: "assets/images", use: "load it with require and a path relative to the screen: <Image source={require(\"../assets/images/…\")} style={{ width, height }} /> from react-native." },
    docs: ["expo", "react"],
    guide: "expo",
    guides: ["frontend-design", "expo", "expo-overview", "expo-router", "expo-native-ui", "expo-ui", "expo-animation", "vercel-react-native-skills"],
    connections: [EXPO],
  },
  wordpress: {
    kind: "wordpress",
    intro: "You build WordPress code (plugins and themes) for the person in this chat.",
    env: [
      "Project: /home/user/app is the site's wp-content: plugins/, themes/, mu-plugins/. Tool paths are relative to it. The project's AGENTS.md names the plugin or theme being built.",
      "WordPress runs in the preview panel (PHP in WebAssembly, SQLite for the database), not on this Linux: there is no web server, MySQL or PHP here. Saved files reach the site within seconds and the page reloads.",
      "`run` with `wp eval '<php>'` runs PHP with WordPress loaded on that site (`wp eval-file -` reads it from stdin); `wp open <path>` shows a page; `wp errors` lists recent PHP errors.",
      "Follow the WordPress coding standards: prefix functions, options and hooks with the plugin's or theme's slug; escape output (esc_html, esc_attr, esc_url, wp_kses_post); sanitize input; check capabilities and nonces on every form, REST route and AJAX handler. Block themes use theme.json and HTML templates.",
    ],
    check: "call check_preview with the page's path (/, /wp-admin/…): it opens it in the panel and lists the PHP errors since your change. Fix them, then `wp eval` to confirm the code does what it should (an option set, a post type registered, a shortcode's output). The panel is on another origin: the clicking tools and design_review can't see it.",
    browse: false,
    images: { dir: null, use: "refer to it from PHP with plugins_url( \"<path inside the plugin>\", __FILE__ ) in a plugin, or get_theme_file_uri( \"<path inside the theme>\" ) in a theme, escaped with esc_url." },
    docs: [],
    guide: "wordpress",
    guides: ["frontend-design", "web-design-guidelines", "wordpress"],
    connections: [],
  },
};

/** search_docs's sources before a project is open: Next.js's, the default kind. */
export const DEFAULT_DOCS: readonly string[] = ["nextjs", "react", "shadcn", "radix", "drizzle", "supabase", "tailwind"];

/** A project's target: its kind's, or Next.js for one without a known kind (an extension's, say). */
export const targetOf = (kind: string | undefined): Target => TARGETS[(kind ?? "next") as TargetKind] ?? TARGETS.next;
