// Plain words for a plugin, shared by the gallery, its page, the permission sheet, the update
// review and Settings: what each part kind is called, what it may do (PERMISSION_TEXT, with the
// hosts named), what it adds to Noveo, and where its code lives. No React, no browser APIs.
import { PERMISSION_TEXT, type Contributes, type Grant, type Manifest, type PartKind, type Permission } from "./manifest";
import type { Parts } from "./parts";
import { parseSource } from "./source";

export const KIND_LABEL: Record<PartKind, { one: string; many: string }> = {
  tools: { one: "tool server", many: "Tools" },
  skills: { one: "skill", many: "Skills" },
  commands: { one: "command", many: "Commands" },
  templates: { one: "template", many: "Templates" },
  design: { one: "design system", many: "Design systems" },
};

/** "3 skills", "1 template". */
export const countOf = (kind: PartKind, n: number) => `${n} ${KIND_LABEL[kind].one}${n === 1 ? "" : "s"}`;

/** A plugin's name as people read it: its displayName, or its npm name without the scope. */
export const titleOf = (m: { name: string; displayName?: string; noveo?: { displayName?: string } }) =>
  m.displayName ?? m.noveo?.displayName ?? m.name.replace(/^@[^/]+\//, "");

/** One permission as a line, with the hosts for `net`. */
export function permissionLine(p: Permission, net: string[]): { label: string; detail: string } {
  const t = PERMISSION_TEXT[p];
  if (p === "net") return { label: net.length === 1 ? `Reach ${net[0]}` : `Reach ${net.length} sites`, detail: `${t.detail} ${net.join(", ")}.` };
  return t;
}

/** Every line a grant reads as: one per permission, with each host on its own for `net`. */
export function grantLines(g: Grant): Array<{ key: string; label: string }> {
  const out: Array<{ key: string; label: string }> = [];
  for (const p of g.permissions) {
    if (p === "net") for (const h of g.net) out.push({ key: `net:${h}`, label: `Reach ${h}` });
    else out.push({ key: p, label: PERMISSION_TEXT[p].label });
  }
  // Hosts asked for beyond a granted net permission (an update that adds a host).
  if (!g.permissions.includes("net")) for (const h of g.net) out.push({ key: `net:${h}`, label: `Reach ${h}` });
  return out;
}

/** What a plugin brings to Noveo's own surfaces, from its contributes block. */
export function contributionLines(c: Contributes): string[] {
  const out: string[] = [];
  for (const k of c.kinds) out.push(`${k.label} in New project`);
  for (const t of c.deployTargets) out.push(`${t.label} in Publish`);
  // Backends and model providers a manifest declares aren't offered anywhere yet, so they aren't listed.
  for (const p of c.panes) out.push(`${p.title} beside the preview`);
  const slash = [...c.commands.map((x) => x.id), ...c.actions.map((x) => x.id)];
  if (slash.length) out.push(slash.length === 1 ? `/${slash[0]} in chat` : `${slash.length} chat commands`);
  if (c.hooks.length) out.push(c.hooks.length === 1 ? "A hook on what the agent does" : `${c.hooks.length} hooks on what the agent does`);
  if (Object.keys(c.settings).length) out.push("Settings of its own");
  return out;
}

/** The last segment of a part's path, as its name: "skills/design" → "design". */
export const partName = (path: string) => path.split("/").at(-1)!.replace(/\.(m?js|md|json)$/, "");

/** How many of each kind, skipping the empty ones. */
export const partSummary = (p: Record<PartKind, number> | Parts) =>
  (Object.entries(p) as Array<[PartKind, number | string[]]>)
    .map(([k, v]) => [k, typeof v === "number" ? v : v.length] as const)
    .filter(([, n]) => n > 0);

/** Where to read its code and its listing. */
export function sourceLinks(spec: string, m?: Pick<Manifest, "homepage" | "repository">): Array<{ label: string; href: string }> {
  const s = parseSource(spec);
  const out: Array<{ label: string; href: string }> = [];
  if (s?.kind === "npm") out.push({ label: "npm", href: `https://www.npmjs.com/package/${s.name}${s.version ? `/v/${s.version}` : ""}` });
  if (s?.kind === "git") out.push({ label: "GitHub", href: `https://github.com/${s.owner}/${s.repo}${s.ref || s.subdir ? `/tree/${s.ref ?? "HEAD"}${s.subdir ? `/${s.subdir}` : ""}` : ""}` });
  const repo = typeof m?.repository === "string" ? m.repository : m?.repository?.url;
  const repoUrl = repo?.replace(/^git\+/, "").replace(/\.git$/, "").replace(/^github:/, "https://github.com/");
  if (repoUrl?.startsWith("https://") && s?.kind !== "git") out.push({ label: "Source", href: repoUrl });
  if (m?.homepage && !out.some((l) => l.href === m.homepage)) out.push({ label: "Website", href: m.homepage });
  return out;
}

/** "sha512-9xQ…f2A=" or a commit's first 12 characters. */
export function shortIntegrity(integrity: string): string {
  if (/^[0-9a-f]{40}$/.test(integrity)) return integrity.slice(0, 12);
  const [alg, sum = ""] = integrity.split("-", 2);
  return sum.length > 10 ? `${alg}-${sum.slice(0, 4)}…${sum.slice(-4)}` : integrity;
}

/** A letter for a plugin without an image. */
export const initialOf = (name: string) => (name.replace(/^@[^/]+\//, "").replace(/^noveo-/, "")[0] ?? "?").toUpperCase();

/** A template's slug across the hub, as the indexer makes it (worker/hub/indexer.ts): package-folder. */
export function templateSlug(pkgName: string, path: string): string {
  const slug = (s: string) => s.toLowerCase().replace(/^@[^/]+\//, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  return `${slug(pkgName)}-${slug(path.split("/").at(-1)!)}`;
}
