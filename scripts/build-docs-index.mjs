// Builds src/mcp/docs-index.json, the agent's offline docs (search_docs in src/mcp/docsSearch.ts):
// the Next.js App Router, React, shadcn/ui (Radix) and Tailwind CSS v4 docs, cut into sections
// by heading. The tab loads it on the first search and indexes it with Orama there.
//
//   node scripts/build-docs-index.mjs          # clone or update the sources, then build
//
// Sources are shallow sparse clones in node_modules/.cache/docs-src. Licences:
// - Next.js (vercel/next.js docs/, MIT), React (reactjs/react.dev, CC BY 4.0), shadcn/ui
//   (shadcn-ui/ui apps/v4/content/docs, MIT): section text is included, with each notice in
//   the index's `licenses`.
// - Tailwind CSS (tailwindlabs/tailwindcss.com) has no open licence ("not licensed under an
//   open-source license"), so only its page titles, headings and the class names they mention
//   are indexed, with links; the agent reads the page itself with web_fetch (tailwindcss.com
//   allows browser requests).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const CACHE = join(ROOT, "node_modules/.cache/docs-src");
const OUT = join(ROOT, "src/mcp/docs-index.json");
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
    id: "tailwind", label: "Tailwind CSS v4", repo: "tailwindlabs/tailwindcss.com", branch: "main", paths: ["/src/docs/"], dir: "src/docs",
    url: (rel) => "https://tailwindcss.com/docs/" + clean(rel), text: false,
    license: "Tailwind CSS documentation is not openly licensed: titles, headings and class names only, with links to tailwindcss.com.",
  },
];

/** A docs path to a URL path: drop number prefixes, extensions and index. */
function clean(rel) {
  return rel.replace(/\.mdx?$/, "").split("/").map((s) => s.replace(/^\d+-/, "")).filter((s) => s !== "index").join("/");
}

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

/** Frontmatter, or Tailwind's `export const title = "..."`. */
function meta(src) {
  const fm = src.match(/^---\n([\s\S]*?)\n---\n/);
  const get = (k) => fm?.[1].match(new RegExp(`^${k}:\\s*(.+)$`, "m"))?.[1].replace(/^["']|["']$/g, "").trim()
    ?? src.match(new RegExp(`export const ${k} = ["'](.+?)["'];?`))?.[1];
  return { title: get("title") ?? "", description: get("description") ?? "", body: fm ? src.slice(fm[0].length) : src };
}

/** MDX to readable markdown: code fences kept, JSX tags and comments dropped, their text kept. */
function prose(md) {
  const out = [];
  let fence = false;
  for (const line of md.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) { fence = !fence; out.push(line.trim().startsWith("```") ? line.replace(/^(\s*```\S*).*$/, "$1") : line); continue; }
    if (fence) { if (!/\[!code/.test(line)) out.push(line); continue; }
    if (/^(import|export) /.test(line)) continue;
    let l = line.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/<\/?[A-Z][\w.]*(\s[^>]*)?\/?>/g, "").replace(/<\/?(div|span|p|br|img|figure|figcaption)(\s[^>]*)?\/?>/g, "");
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

const docs = [];
const licenses = {};
const versions = {};
for (const src of SOURCES) {
  const { dir, commit } = sync(src);
  versions[src.id] = `${src.repo}@${commit.slice(0, 10)}`;
  licenses[src.id] = src.license;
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
  console.log(`${src.label}: ${docs.filter((d) => d.source === src.id).length} sections (${versions[src.id]})`);
}

const json = JSON.stringify({ built: new Date().toISOString().slice(0, 10), versions, licenses, docs });
writeFileSync(OUT, json);
console.log(`${docs.length} sections, ${(json.length / 2 ** 20).toFixed(2)} MB -> ${relative(ROOT, OUT)}`);
