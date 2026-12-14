// The platform pages (noveo.dev/build/<slug>, PlatformPage.tsx): one per stack a project can be
// (src/kinds.ts). Everything said here is what the app does for that stack today: the starts
// are New project's, the runtime is what runs it on Linux in the tab, and "ship" lists only
// what works for it. Data only, so the route can prerender every page.
import {
  siAstro, siHtml5, siNextdotjs, siNodedotjs, siNuxt, siPhp, siReactrouter, siSvelte, siVite, siWordpress,
  type SimpleIcon,
} from "simple-icons";

export type Platform = {
  slug: string;
  /** The kind's id in the app (src/kinds.ts): /app?stack=<kind> opens New project with it picked. */
  kind: string;
  name: string;
  icon: SimpleIcon;
  runtime: { name: string; icon: SimpleIcon };
  /** What the hero's points unfold into: a page of content, or an app's screen. */
  shape: "site" | "app";
  title: string;
  lede: string;
  /** Four things it does here, as the homepage's caps. */
  caps: Array<[string, string]>;
  /** Where a project starts, as New project lists them. */
  starts: Array<[string, string]>;
  /** How a project leaves the browser. */
  ship: string;
  /** Said once, plainly, where it applies. */
  note?: string;
};

const NODE = { name: "Node", icon: siNodedotjs };
const CHECKS: [string, string] = ["Fixes its own errors", "TypeScript 7 and oxlint check its work after each turn."];
const GITHUB_ZIP = "Push it to GitHub or download the source as a .zip.";
const FIRST_INSTALL = (name: string) => `The first ${name} project installs its packages from npm, which takes a minute or two. The next ones start faster.`;

/** A Node framework's page: the same story, its own name and words. */
const framework = (p: { slug: string; kind: string; name: string; icon: SimpleIcon; shape: "site" | "app"; title: string; lede: string; what: [string, string]; server?: string }): Platform => ({
  ...p,
  runtime: NODE,
  caps: [p.what, ["A real dev server", `${p.server ?? `${p.name}'s own dev server`} runs in Linux in the tab.`], ["Changes show as they land", "The preview reloads on every save."], CHECKS],
  starts: [["Starter app", "A small page to build on"]],
  ship: GITHUB_ZIP,
  note: FIRST_INSTALL(p.name),
});

export const PLATFORMS: Platform[] = [
  {
    slug: "nextjs", kind: "next", name: "Next.js", icon: siNextdotjs, runtime: NODE, shape: "app",
    title: "Build Next.js apps with AI, in your browser",
    lede: "Describe it and an agent writes the app, runs next dev with Turbopack and checks the page. It all happens in this tab.",
    caps: [
      ["Full-stack", "Pages, server code and API routes in one project."],
      ["A database when it needs one", "Postgres in the tab, with Drizzle."],
      CHECKS,
      ["Undo anything", "Every turn is a commit you can go back to."],
    ],
    starts: [["Starter app", "A small app to build on"], ["Template", "Ready-made apps from packages"], ["GitHub repo", "One of yours or any public repo"], ["Folder", "A project from this computer"]],
    ship: "Deploy to Vercel, Cloudflare or Railway on your own account, push to GitHub, or download a .zip.",
  },
  {
    slug: "wordpress", kind: "wordpress", name: "WordPress", icon: siWordpress, runtime: { name: "PHP", icon: siPhp }, shape: "site",
    title: "Build WordPress plugins and themes with AI, in your browser",
    lede: "WordPress and PHP run in the tab with WordPress Playground. The agent writes your plugin or theme and the site updates as it goes.",
    caps: [
      ["Plugins and themes", "A plugin with a test site around it, or a block theme that's active from the start."],
      ["Your live site", "Pull a copy, change it here, push the changes back."],
      ["Backups too", "Start from a .zip, .wpress or .sql file."],
      ["Your PHP version", "Pick the PHP the site runs on."],
    ],
    starts: [["New plugin", "A plugin with a test site around it"], ["New theme", "A block theme, active from the start"], ["Empty site", "A fresh install to try things on"], ["Your live site", "Pull a copy, push changes back"], ["Backup file", "A .zip, .wpress or .sql file"]],
    ship: "Push changes back to your live site with the Noveo Connect plugin, or download the code.",
  },
  framework({
    slug: "vite", kind: "vite", name: "Vite + React", icon: siVite, shape: "app",
    title: "Build React apps with Vite and AI, in your browser",
    lede: "A Vite and React app, written by an agent and running in this tab. Fast to start, fast to change.",
    what: ["React, the light way", "A client-side app with Vite's fast reloads."],
  }),
  framework({
    slug: "astro", kind: "astro", name: "Astro", icon: siAstro, shape: "site",
    title: "Build Astro sites with AI, in your browser",
    lede: "Content sites, blogs and docs in Astro, written by an agent and running in this tab.",
    what: ["Made for content", "Pages, posts and layouts that ship little JavaScript."],
  }),
  framework({
    slug: "sveltekit", kind: "sveltekit", name: "SvelteKit", icon: siSvelte, shape: "app",
    title: "Build SvelteKit apps with AI, in your browser",
    lede: "Full-stack Svelte, written by an agent and running in this tab.",
    what: ["Full-stack Svelte", "Pages and server code in one project."],
  }),
  framework({
    slug: "nuxt", kind: "nuxt", name: "Nuxt", icon: siNuxt, shape: "app",
    title: "Build Nuxt apps with AI, in your browser",
    lede: "Full-stack Vue, written by an agent and running in this tab.",
    what: ["Full-stack Vue", "Pages and server routes in one project."],
  }),
  framework({
    slug: "react-router", kind: "react-router", name: "React Router", icon: siReactrouter, shape: "app",
    title: "Build React Router apps with AI, in your browser",
    lede: "React Router's framework mode, the one that was Remix, written by an agent and running in this tab.",
    what: ["Formerly Remix", "Routes with their own data loading and actions."],
  }),
  framework({
    slug: "html", kind: "static", name: "HTML", icon: siHtml5, shape: "site",
    title: "Build plain HTML sites with AI, in your browser",
    lede: "Pages, styles and a little script, with no framework to learn. Written by an agent and running in this tab.",
    what: ["Just the web", "HTML, CSS and JavaScript, with Tailwind ready."],
    server: "Vite's dev server",
  }),
];

export const platformBySlug = (slug: string) => PLATFORMS.find((p) => p.slug === slug) ?? null;
