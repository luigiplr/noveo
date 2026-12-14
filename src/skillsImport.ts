// Where an added guide comes from (Settings → Skills): a GitHub folder or SKILL.md link, a
// folder or .zip from this computer, or one written by hand. Each ends as a UserSkill
// (src/skillsCatalog.ts) to preview before it is added.
//
// GitHub: the contents API (api.github.com, CORS) lists the folder and its references, and
// each file comes from raw.githubusercontent.com (CORS, no API quota). The repository's
// licence comes from /repos/{o}/{r}/license. The user's GitHub token goes along when they have
// connected one; without it GitHub allows 60 API requests an hour.
import { unzipSync } from "fflate";
import { githubToken } from "./github";
import { netFetch } from "./net";
import { prepareSkill, type UserSkill } from "./skillsCatalog";

export type Draft = {
  skill: UserSkill;
  /** The licence to show, and where it was found; null when nothing states one. */
  license: { name: string; from: string } | null;
  /** Files left out (binary, or too deep). */
  skipped: string[];
};

const LICENSE_FILE = /^(LICEN[CS]E|COPYING)(\.(md|txt))?$/i;
const SKIP = new Set([".DS_Store", "Thumbs.db"]);
const text = new TextDecoder("utf-8", { fatal: true });

function licenseOf(skill: UserSkill, repoLicense?: string | null): Draft["license"] {
  if (skill.license) return { name: skill.license, from: "its SKILL.md" };
  const file = Object.entries(skill.files).find(([p]) => !p.includes("/") && LICENSE_FILE.test(p));
  if (file) return { name: guessSpdx(file[1]) ?? "See its licence file", from: file[0] };
  if (repoLicense) return { name: repoLicense, from: "the repository" };
  return null;
}

/** A licence file's SPDX name, when its first lines say it plainly. */
function guessSpdx(t: string): string | null {
  const head = t.slice(0, 600);
  if (/MIT License|Permission is hereby granted, free of charge/i.test(head)) return "MIT";
  if (/Apache License[\s\S]{0,40}Version 2\.0/i.test(head)) return "Apache-2.0";
  if (/BSD 3-Clause/i.test(head)) return "BSD-3-Clause";
  if (/BSD 2-Clause/i.test(head)) return "BSD-2-Clause";
  if (/Creative Commons Attribution 4\.0/i.test(head)) return "CC-BY-4.0";
  if (/Mozilla Public License[\s\S]{0,20}2\.0/i.test(head)) return "MPL-2.0";
  if (/GNU GENERAL PUBLIC LICENSE/i.test(head)) return "GPL";
  return null;
}

/** Text files by path; anything that isn't UTF-8 is skipped. */
function decodeAll(entries: Array<[string, Uint8Array]>) {
  const files: Record<string, string> = {};
  const skipped: string[] = [];
  for (const [path, bytes] of entries) {
    try { files[path] = text.decode(bytes); } catch { skipped.push(path); }
  }
  return { files, skipped };
}

// --- GitHub ----------------------------------------------------------------------------------
type GhLink = { owner: string; repo: string; ref?: string; dir: string };

/** A folder (tree), a SKILL.md (blob or raw) or a repository root on GitHub; null when it isn't one. */
export function parseSkillUrl(input: string): GhLink | null {
  let u: URL;
  try { u = new URL(input.trim()); } catch { return null; }
  const parts = u.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const stripSkill = (p: string[]) => (p.at(-1)?.toLowerCase() === "skill.md" ? p.slice(0, -1) : p).join("/");
  if (u.hostname === "raw.githubusercontent.com" && parts.length >= 3) {
    const [owner, repo, ...rest] = parts;
    const refLen = rest[0] === "refs" && rest[1] === "heads" ? 3 : 1;
    return { owner: owner!, repo: repo!, ref: rest.slice(0, refLen).join("/").replace(/^refs\/heads\//, ""), dir: stripSkill(rest.slice(refLen)) };
  }
  if ((u.hostname === "github.com" || u.hostname === "www.github.com") && parts.length >= 2) {
    const [owner = "", repo = "", kind, ref, ...rest] = parts;
    if (!kind) return { owner, repo: repo.replace(/\.git$/, ""), dir: "" };
    if ((kind === "tree" || kind === "blob") && ref) return { owner, repo, ref, dir: stripSkill(rest) };
  }
  return null;
}

async function gh(path: string): Promise<Response> {
  const token = (await githubToken().catch(() => null)) ?? undefined;
  return netFetch(`https://api.github.com${path}`, {
    headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", ...(token ? { authorization: `Bearer ${token}` } : {}) },
  });
}

async function ghJson<T>(path: string): Promise<T> {
  const r = await gh(path);
  if (r.status === 404) throw new Error("GitHub can't find that. Check the link, or connect GitHub for a private repository.");
  if (r.status === 403 || r.status === 429) throw new Error("GitHub's hourly limit is used up. Connect GitHub in Settings, or try again later.");
  if (!r.ok) throw new Error(`GitHub answered ${r.status}.`);
  return r.json() as Promise<T>;
}

type ContentEntry = { type: "file" | "dir" | "symlink" | "submodule"; path: string; name: string; size: number; download_url: string | null };

/** A guide from GitHub: its folder's files (references and all) and the repository's licence. */
export async function fromGithub(url: string): Promise<Draft> {
  const link = parseSkillUrl(url);
  if (!link) throw new Error("That isn't a GitHub folder or SKILL.md link.");
  const { owner, repo, dir } = link;
  const q = (p: string) => p.split("/").map(encodeURIComponent).join("/");
  const ref = link.ref ?? (await ghJson<{ default_branch: string }>(`/repos/${owner}/${repo}`)).default_branch;
  // The commit, so every file comes from the same one and the source names it.
  const commit = await gh(`/repos/${owner}/${repo}/commits/${encodeURIComponent(ref)}`).then((r) => (r.ok ? r.json() : null)).then((c) => (c?.sha as string | undefined) ?? ref);

  const entries: ContentEntry[] = [];
  async function walk(path: string, depth: number) {
    const list = await ghJson<ContentEntry[] | ContentEntry>(`/repos/${owner}/${repo}/contents/${q(path)}?ref=${encodeURIComponent(commit)}`);
    if (!Array.isArray(list)) throw new Error("That link is a file. Link its folder, or the SKILL.md itself.");
    for (const e of list) {
      if (e.type === "file" && !SKIP.has(e.name)) entries.push(e);
      else if (e.type === "dir" && depth < 3 && !e.name.startsWith(".")) await walk(e.path, depth + 1);
    }
  }
  await walk(dir, 0);
  if (!entries.some((e) => e.path === (dir ? `${dir}/` : "") + "SKILL.md")) throw new Error("There's no SKILL.md in that folder.");
  if (entries.length > 200) throw new Error(`That folder has ${entries.length} files. The most is 200.`);

  const raw = await Promise.all(entries.map(async (e): Promise<[string, Uint8Array]> => {
    const r = await netFetch(`https://raw.githubusercontent.com/${owner}/${repo}/${commit}/${q(e.path)}`);
    if (!r.ok) throw new Error(`Couldn't fetch ${e.name} (${r.status}).`);
    return [dir ? e.path.slice(dir.length + 1) : e.path, new Uint8Array(await r.arrayBuffer())];
  }));
  const { files, skipped } = decodeAll(raw);

  const lic = await gh(`/repos/${owner}/${repo}/license`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const repoLicense = lic?.license?.spdx_id && lic.license.spdx_id !== "NOASSERTION" ? lic.license.spdx_id : lic?.license?.name ?? null;
  const pretty = `https://github.com/${owner}/${repo}/tree/${ref}${dir ? `/${dir}` : ""}`;
  const skill = prepareSkill(files, { kind: "github", url: pretty, repo: `${owner}/${repo}`, ref: commit.slice(0, 7) });
  return { skill, license: licenseOf(skill, repoLicense), skipped };
}

// --- this computer ---------------------------------------------------------------------------
/** Keeps the files under the shallowest SKILL.md, with paths inside its folder. */
function rootAtSkill(entries: Array<[string, Uint8Array]>) {
  const usable = entries.filter(([p]) => !p.startsWith("__MACOSX/") && !p.split("/").some((s) => s === ".git") && !SKIP.has(p.split("/").at(-1)!));
  const mains = usable.map(([p]) => p).filter((p) => p.split("/").at(-1)!.toLowerCase() === "skill.md").sort((a, b) => a.split("/").length - b.split("/").length);
  if (!mains.length) throw new Error("There's no SKILL.md in it.");
  const base = mains[0]!.split("/").slice(0, -1).join("/");
  const prefix = base ? base + "/" : "";
  return usable
    .filter(([p]) => p.startsWith(prefix))
    .map(([p, b]): [string, Uint8Array] => {
      const rel = p.slice(prefix.length);
      return [rel.toLowerCase() === "skill.md" ? "SKILL.md" : rel, b];
    });
}

/** A .zip, a single SKILL.md, or a folder's files (from <input webkitdirectory>). */
export async function fromFiles(list: FileList | File[]): Promise<Draft> {
  const all = Array.from(list);
  const [first] = all;
  if (!first) throw new Error("Nothing was picked.");
  let entries: Array<[string, Uint8Array]>;
  let label: string;
  if (all.length === 1 && /\.zip$/i.test(first.name)) {
    label = first.name;
    const z = unzipSync(new Uint8Array(await first.arrayBuffer()));
    entries = Object.entries(z).filter(([p]) => !p.endsWith("/"));
  } else if (all.length === 1 && !first.webkitRelativePath) {
    label = first.name;
    if (!/\.md$/i.test(first.name)) throw new Error("Pick a SKILL.md, a .zip or a folder.");
    entries = [["SKILL.md", new Uint8Array(await first.arrayBuffer())]];
  } else {
    label = first.webkitRelativePath.split("/")[0] || "folder";
    entries = await Promise.all(all.map(async (f): Promise<[string, Uint8Array]> => [f.webkitRelativePath || f.name, new Uint8Array(await f.arrayBuffer())]));
  }
  const { files, skipped } = decodeAll(rootAtSkill(entries));
  const skill = prepareSkill(files, { kind: "upload", file: label });
  return { skill, license: licenseOf(skill), skipped };
}

/** One written in Settings: the frontmatter goes through the same check as any other. */
export function fromForm(name: string, description: string, body: string): UserSkill {
  const fm = `---\nname: ${JSON.stringify(name.trim())}\ndescription: ${JSON.stringify(description.trim())}\n---\n\n`;
  return prepareSkill({ "SKILL.md": fm + body.trim() + "\n" }, { kind: "made" });
}
