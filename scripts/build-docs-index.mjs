// Builds the agent's docs (search_docs in src/mcp/docsSearch.ts): the Next.js App Router, React,
// shadcn/ui, Radix Primitives, Drizzle ORM (Postgres), Supabase (database and auth guides),
// Tailwind CSS v4, Astro, Svelte, SvelteKit, Nuxt, Vite, React Router and Expo docs, cut into
// sections by heading. Each source is one gzipped file named by its content's hash, served from
// the noveo-docs R2 bucket at docs.noveo.dev (infra/docs.tf) with a year's immutable caching, so
// it stays out of the app's bundle and its deploys, and the edge answers repeat loads (Cloudflare
// caches .gz by default; the tab unzips it with DecompressionStream). The app
// bundles only src/mcp/docs-manifest.json (which file each source is); the tab fetches the
// sources the open project's kind uses on its first search and indexes them with Orama there.
//
//   node scripts/build-docs-index.mjs            # clone or update the sources, then build
//   node scripts/build-docs-index.mjs --publish  # and upload the files the bucket lacks
//                                                # (wrangler; on Luigi's Mac XDG_CONFIG_HOME=~/.config/wrangler-v0id)
//
// Sources are shallow sparse clones in node_modules/.cache/docs-src. Licences:
// - Next.js (vercel/next.js docs/, MIT), React (reactjs/react.dev, CC BY 4.0), shadcn/ui
//   (shadcn-ui/ui apps/v4/content/docs, MIT), Radix Primitives (radix-ui/website
//   data/primitives/docs, MIT, (c) 2024 WorkOS), Drizzle ORM (drizzle-team/drizzle-orm-docs
//   src/content/docs/pg, CC BY 4.0) and Supabase (supabase/supabase apps/docs/content/guides,
//   Apache-2.0): section text is included, with each notice in the index's `licenses`.
// - Tailwind CSS (tailwindlabs/tailwindcss.com) has no open licence ("not licensed under an
//   open-source license"), so only its page titles, headings and the class names they mention
//   are indexed, with links; the agent reads the page itself with web_fetch (tailwindcss.com
//   allows browser requests).
// - Astro (withastro/docs), Svelte (sveltejs/svelte), SvelteKit (sveltejs/kit), Nuxt (nuxt/nuxt),
//   Vite (vitejs/vite), React Router (remix-run/react-router) and Expo (expo/expo): MIT, each
//   notice in its file's `license`.
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const CACHE = join(ROOT, "node_modules/.cache/docs-src");
const OUT_DIR = join(ROOT, "node_modules/.cache/docs-out");
const MANIFEST = join(ROOT, "src/mcp/docs-manifest.json");
const BUCKET = "noveo-docs";
const HOST = "https://docs.noveo.dev/";
const MAX_SECTION = 6000;

const SOURCES = [
  {
    id: "nextjs", label: "Next.js", repo: "vercel/next.js", branch: "canary", paths: ["/docs/01-app/"], dir: "docs/01-app",
    url: (rel) => "https://nextjs.org/docs/app/" + clean(rel), text: true,
    license: "Next.js documentation, Copyright (c) 2025 Vercel, Inc. MIT License.",
  },
  {
    id: "react", label: "React", repo: "reactjs/react.dev", branch: "main", paths: ["/src/content/reference/", "/src/content/learn/"], dir: "src/content",
    url: (rel) => "https://react.dev/" + clean(rel), text: true,
    license: "React documentation (react.dev) by Meta Platforms, Inc. and contributors, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).",
  },
  {
    id: "shadcn", label: "shadcn/ui", repo: "shadcn-ui/ui", branch: "main", paths: ["/apps/v4/content/docs/"], dir: "apps/v4/content/docs",
    // The Radix flavour (this project's components use radix-ui); not the Base UI or React Aria copies, nor the changelog.
    skip: (rel) => /^(components|ai-elements)\/(base|aria)\//.test(rel) || rel.startsWith("changelog/"),
    url: (rel) => "https://ui.shadcn.com/docs/" + clean(rel.replace(/^\(root\)\//, "")), text: true,
    license: "shadcn/ui documentation, Copyright (c) 2023 shadcn. MIT License.",
  },
  {
    id: "radix", label: "Radix Primitives", repo: "radix-ui/website", branch: "main", paths: ["/data/primitives/docs/"], dir: "data/primitives/docs",
    url: (rel) => "https://www.radix-ui.com/primitives/docs/" + clean(rel), text: true,
    license: "Radix Primitives documentation (radix-ui/website), Copyright (c) 2024 WorkOS. MIT License.",
  },
  {
    // The Postgres pages (this project's database is Postgres), without other providers' and libraries' connectors.
    id: "drizzle", label: "Drizzle ORM", repo: "drizzle-team/drizzle-orm-docs", branch: "main", paths: ["/src/content/docs/pg/"], dir: "src/content/docs/pg",
    skip: (rel) => /^connect-(?!overview|neon|supabase|pglite)/.test(rel) || /^(arktype|effect-schema|typebox|typebox-legacy|valibot|realtime-)/.test(rel),
    url: (rel) => "https://orm.drizzle.team/docs/" + clean(rel), text: true,
    license: "Drizzle ORM documentation (drizzle-team/drizzle-orm-docs) by Drizzle Team, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).",
  },
  {
    // The guides a Next.js app on Supabase needs: the database and auth, and the Next.js quickstart.
    id: "supabase", label: "Supabase", repo: "supabase/supabase", branch: "master",
    paths: ["/apps/docs/content/guides/database/", "/apps/docs/content/guides/auth/", "/apps/docs/content/guides/getting-started/quickstarts/nextjs.mdx"], dir: "apps/docs/content/guides",
    // Left out to keep the index small: tool-specific pages, extensions, replication, and auth for
    // native apps, enterprise and third parties (social sign-in keeps GitHub and Google).
    skip: (rel) => /^database\/(beekeeper-studio|dbeaver|metabase|pgadmin|prisma|multigres|orioledb|migrating-to-pg-partman|extensions|replication|setup-replication|postgres\/(setup-replication|postgres-log-config|which-version))/.test(rel)
      || /^auth\/(_|auth-helpers|enterprise-sso|oauth-server|third-party|native-mobile|auth-web3|debugging|social-sign-in\/auth-(?!github|google))/.test(rel),
    url: (rel) => "https://supabase.com/docs/guides/" + clean(rel), text: true,
    license: "Supabase documentation (supabase/supabase), Copyright Supabase, Inc. Apache License 2.0 (https://www.apache.org/licenses/LICENSE-2.0).",
  },
  {
    id: "tailwind", label: "Tailwind CSS v4", repo: "tailwindlabs/tailwindcss.com", branch: "main", paths: ["/src/docs/"], dir: "src/docs",
    url: (rel) => "https://tailwindcss.com/docs/" + clean(rel), text: false,
    license: "Tailwind CSS documentation is not openly licensed: titles, headings and class names only, with links to tailwindcss.com.",
  },
  {
    // English only; CMS and migration guides left out to keep it small.
    id: "astro", label: "Astro", repo: "withastro/docs", branch: "main", paths: ["/src/content/docs/en/"], dir: "src/content/docs/en",
    skip: (rel) => /^guides\/(cms|migrate-to-astro|media)\//.test(rel),
    url: (rel) => "https://docs.astro.build/en/" + clean(rel) + "/", text: true,
    license: "Astro documentation (withastro/docs), Copyright (c) 2022 withastro. MIT License.",
  },
  {
    id: "svelte", label: "Svelte", repo: "sveltejs/svelte", branch: "main", paths: ["/documentation/docs/"], dir: "documentation/docs",
    url: (rel) => "https://svelte.dev/docs/svelte/" + last(rel), text: true,
    license: "Svelte documentation (sveltejs/svelte), Copyright (c) 2016-25 these people (github.com/sveltejs/svelte/graphs/contributors). MIT License.",
  },
  {
    id: "sveltekit", label: "SvelteKit", repo: "sveltejs/kit", branch: "main", paths: ["/documentation/docs/"], dir: "documentation/docs",
    url: (rel) => "https://svelte.dev/docs/kit/" + last(rel), text: true,
    license: "SvelteKit documentation (sveltejs/kit), Copyright (c) 2020 these people (github.com/sveltejs/kit/graphs/contributors). MIT License.",
  },
  {
    id: "nuxt", label: "Nuxt", repo: "nuxt/nuxt", branch: "main", paths: ["/docs/"], dir: "docs",
    url: (rel) => "https://nuxt.com/docs/4.x/" + clean(rel), text: true,
    license: "Nuxt documentation (nuxt/nuxt), Copyright (c) 2016-present Nuxt Team. MIT License.",
  },
  {
    id: "vite", label: "Vite", repo: "vitejs/vite", branch: "main", paths: ["/docs/guide/", "/docs/config/"], dir: "docs",
    url: (rel) => "https://vite.dev/" + clean(rel), text: true,
    license: "Vite documentation (vitejs/vite), Copyright (c) 2019-present VoidZero Inc. and Vite contributors. MIT License.",
  },
  {
    id: "react-router", label: "React Router", repo: "remix-run/react-router", branch: "main", paths: ["/docs/"], dir: "docs",
    skip: (rel) => /^(community|upgrading)\//.test(rel),
    url: (rel) => "https://reactrouter.com/" + clean(rel), text: true,
    license: "React Router documentation (remix-run/react-router), Copyright (c) React Training LLC 2015-2019, Copyright (c) Remix Software Inc. 2020-2021, Copyright (c) Shopify Inc. 2022-2023. MIT License.",
  },
  {
    // The guides an app needs and SDK 58's reference (the starter's), not every SDK or EAS's account pages.
    id: "expo", label: "Expo", repo: "expo/expo", branch: "main",
    paths: ["/docs/pages/router/", "/docs/pages/guides/", "/docs/pages/develop/", "/docs/pages/get-started/", "/docs/pages/versions/v58.0.0/", "/docs/pages/workflow/", "/docs/pages/linking/", "/docs/pages/build/", "/docs/pages/deploy/"], dir: "docs/pages",
    url: (rel) => "https://docs.expo.dev/" + clean(rel) + "/", text: true,
    license: "Expo documentation (expo/expo), Copyright (c) 2015-present 650 Industries, Inc. (aka Expo). MIT License.",
  },
];

/** A docs path to a URL path: drop number prefixes ("01-", Nuxt's "1."), extensions and index. */
function clean(rel) {
  return rel.replace(/\.mdx?$/, "").split("/").map((s) => s.replace(/^\d+[-.]/, "")).filter((s) => s !== "index").join("/");
}
/** Svelte's pages are named by their file alone, without the section folders. */
const last = (rel) => clean(rel).split("/").pop();

function sync(src) {
  const dir = join(CACHE, src.id);
  const git = (...a) => execFileSync("git", a, { cwd: existsSync(dir) ? dir : CACHE, stdio: ["ignore", "pipe", "inherit"] }).toString().trim();
  mkdirSync(CACHE, { recursive: true });
  if (!existsSync(dir)) {
    git("clone", "-q", "--depth", "1", "--filter=blob:none", "--sparse", "-b", src.branch, `https://github.com/${src.repo}.git`, dir);
    git("sparse-checkout", "set", "--no-cone", ...src.paths);
  } else if (!process.argv.includes("--offline")) {
    git("fetch", "-q", "--depth", "1", "origin", src.branch);
    git("reset", "-q", "--hard", "FETCH_HEAD");
  }
  return { dir, commit: git("rev-parse", "HEAD") };
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.mdx?$/.test(name)) out.push(p);
  }
  return out;
}

/** Frontmatter, Tailwind's `export const title = "..."`, or the page's first heading. */
function meta(src) {
  const fm = src.match(/^---\n([\s\S]*?)\n---\n/);
  const get = (k) => fm?.[1].match(new RegExp(`^${k}:\\s*(.+)$`, "m"))?.[1].replace(/^["']|["']$/g, "").trim()
    ?? src.match(new RegExp(`export const ${k} = ["'](.+?)["'];?`))?.[1];
  const body = fm ? src.slice(fm[0].length) : src;
  // Radix names them metaTitle; Drizzle's pages have no frontmatter, only a # heading.
  const h1 = body.match(/^#\s+(.+)$/m)?.[1].trim();
  return { title: get("title") ?? get("metaTitle") ?? h1 ?? "", description: get("description") ?? get("metaDescription") ?? "", body };
}

/** MDX to readable markdown: code fences kept, JSX tags and comments dropped, their text kept. */
function prose(md) {
  const out = [];
  let fence = false;
  for (const line of md.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) { fence = !fence; out.push(line.trim().startsWith("```") ? line.replace(/^(\s*```\S*).*$/, "$1") : line); continue; }
    if (fence) { if (!/\[!code/.test(line)) out.push(line); continue; }
    if (/^(import|export) /.test(line)) continue;
    const l = line.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/<\/?[A-Z][\w.]*(\s[^>]*)?\/?>/g, "").replace(/<\/?(div|span|p|br|img|figure|figcaption)(\s[^>]*)?\/?>/g, "");
    out.push(l);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

const slug = (h) => h.toLowerCase().replace(/<[^>]+>|`/g, "").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-");

/** Sections split at ## and ###, each with its heading path. */
function sections(body) {
  const lines = body.split("\n");
  const out = [];
  let cur = { heading: "", anchor: "", lines: [] };
  let h2 = "";
  let fence = false;
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const m = !fence && line.match(/^(#{2,3})\s+(.+?)\s*(\{#[\w-]+\})?$/);
    if (m) {
      out.push(cur);
      const h = m[2].replace(/`/g, "");
      if (m[1] === "##") h2 = h;
      cur = { heading: m[1] === "##" ? h : `${h2} › ${h}`, anchor: m[3]?.slice(2, -1) ?? slug(m[2]), lines: [] };
      continue;
    }
    cur.lines.push(line);
  }
  out.push(cur);
  return out.map((s) => ({ ...s, text: s.lines.join("\n").trim() })).filter((s) => s.text || s.heading);
}

/** Class names and code words a Tailwind page mentions (`@container`, `md:flex`): names, not prose. */
function codeWords(text) {
  const words = new Set();
  for (const [, w] of text.matchAll(/`([^`\n]{2,40})`/g)) if (/^[@\w][\w:@\-/[\]().%]*$/.test(w)) words.add(w);
  return [...words].slice(0, 60).join(" ");
}

const manifest = { built: new Date().toISOString().slice(0, 10), base: HOST, sources: {} };
rmSync(OUT_DIR, { recursive: true, force: true });
mkdirSync(OUT_DIR, { recursive: true });
for (const src of SOURCES) {
  const docs = [];
  const { dir, commit } = sync(src);
  const version = `${src.repo}@${commit.slice(0, 10)}`;
  const base = join(dir, src.dir);
  for (const file of walk(base)) {
    const rel = relative(base, file);
    if (src.skip?.(rel)) continue;
    const { title, description, body } = meta(readFileSync(file, "utf8"));
    const page = src.url(rel);
    // Next.js shares pages with the Pages Router; this project is App Router only.
    const md = prose(body.replace(/<PagesOnly>[\s\S]*?<\/PagesOnly>/g, ""));
    for (const s of sections(md)) {
      const url = s.anchor ? `${page}#${s.anchor}` : page;
      if (!src.text) {
        docs.push({ source: src.id, title: title || rel, heading: s.heading, url, text: "", keywords: codeWords(s.text) });
        continue;
      }
      const text = (s.heading ? s.text : [description, s.text].filter(Boolean).join("\n\n")).slice(0, MAX_SECTION);
      if (text.length < 20 && !s.heading) continue;
      docs.push({ source: src.id, title: title || rel, heading: s.heading, url, text, keywords: "" });
    }
  }
  const json = JSON.stringify({ source: src.id, version, license: src.license, docs });
  const file = `${src.id}.${createHash("sha256").update(json).digest("hex").slice(0, 12)}.json.gz`;
  const gz = gzipSync(json, { level: 9 });
  writeFileSync(join(OUT_DIR, file), gz);
  manifest.sources[src.id] = { label: src.label, file, version, license: src.license, sections: docs.length, bytes: gz.length };
  console.log(`${src.label}: ${docs.length} sections, ${(gz.length / 2 ** 20).toFixed(2)} MB gzipped (${version}) -> ${file}`);
}
writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + "\n");
console.log(`-> ${relative(ROOT, MANIFEST)}`);

// Upload what the bucket doesn't have yet. A file's name is its content's hash, so one that is
// there is the same file: nothing is overwritten, and the cached copies at the edge stay true.
if (process.argv.includes("--publish")) {
  for (const { file } of Object.values(manifest.sources)) {
    const there = await fetch(HOST + file, { method: "HEAD" }).then((r) => r.ok, () => false);
    if (there) { console.log(`${file}: already published`); continue; }
    execFileSync("pnpm", ["exec", "wrangler", "r2", "object", "put", `${BUCKET}/${file}`, "--remote", "--file", join(OUT_DIR, file),
      "--content-type", "application/gzip", "--cache-control", "public, max-age=31536000, immutable"], { cwd: ROOT, stdio: "inherit" });
  }
}
