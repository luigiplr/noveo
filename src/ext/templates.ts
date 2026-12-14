// A package's templates: each a folder of project files (templates/<slug>/ by convention, or
// what the manifest's noveo.templates lists). Installing one makes a new project from the
// files that were verified at install (./store.ts) and nothing else: no fetch happens here.
//
// A template says what it is in a template.json beside its files (TemplateMetaSchema), or in
// the manifest's contributes.templates entry whose `files` is the folder, or in a package.json
// in the folder (its description; the folder's name is the title). The template.json itself is
// never copied into the project. A Next.js template whose dependencies are all on the disk's
// warm starter (./warmStarter.ts) opens at once, with no install.
import * as z from "zod";
import { FRAMEWORKS, type NodeKind } from "../frameworks";
import { activePackages, type ActivePackage } from "./active";
import { filesUnder, slugOf, textOf } from "./partFiles";
import { packageId, parseSource } from "./source";
import type { ExtensionStore } from "./store";
import { onWarmStarter } from "./warmStarter";

/** The kinds a template's files can start: Next.js and the other Node frameworks (src/frameworks.ts). */
export const TEMPLATE_KINDS: readonly string[] = ["next", ...Object.keys(FRAMEWORKS)];

/** template.json, in the template's folder. */
export const TemplateMetaSchema = z.object({
  /** What the gallery calls it. */
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(160).default(""),
  /** The project kind it makes: "next" (the default) or another Node framework's. */
  kind: z.string().min(1).max(48).default("next"),
  /** A preview image inside the template's folder. */
  image: z.string().regex(/^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[\w@./+-]{1,200}$/).optional(),
});
export type TemplateMeta = z.infer<typeof TemplateMetaSchema>;

export type TemplateInfo = {
  /** The package's spec without its pin (npm:noveo-saas-starter): installTemplate's first argument. */
  spec: string;
  /** The template's slug inside the package: installTemplate's second argument. */
  slug: string;
  name: string;
  description: string;
  kind: string;
  /** Its dependencies are all on the warm starter, so the project opens with no install. */
  instant: boolean;
  /** The package it comes from, as the gallery names it. */
  packageLabel: string;
  /** The preview image's path inside the package, if it has one. */
  image?: string;
  fileCount: number;
  bytes: number;
};

const TEMPLATE_JSON = "template.json";

function json(bytes: Uint8Array | undefined): unknown {
  const t = textOf(bytes);
  if (t === null) return undefined;
  try { return JSON.parse(t); } catch { return undefined; }
}

const titleOf = (folder: string) => {
  const s = folder.split("/").at(-1)!.replace(/[-_]+/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** One package's templates, from its verified files. A folder with no files (installed before parts were kept) is left out. */
export function templatesOf(a: ActivePackage): Array<TemplateInfo & { folder: string; files: Record<string, Uint8Array> }> {
  const out: Array<TemplateInfo & { folder: string; files: Record<string, Uint8Array> }> = [];
  const seen = new Set<string>();
  for (const folder of a.parts.templates) {
    const all = filesUnder(a.files, folder);
    if (!Object.keys(all).length) continue;
    const slug = slugOf(folder.split("/").at(-1)!);
    if (!slug || seen.has(slug)) continue;
    const declared = a.pkg.manifest.contributes.templates.find((t) => !t.tool && t.files?.replace(/\/$/, "") === folder);
    const own = TemplateMetaSchema.safeParse(json(all[TEMPLATE_JSON]));
    if (all[TEMPLATE_JSON] && !own.success) console.warn(`[templates] ${a.pkg.name}'s ${folder}/template.json doesn't check out:`, own.error.issues[0]?.message);
    const pkg = json(all["package.json"]) as { description?: unknown; dependencies?: Record<string, string>; devDependencies?: Record<string, string> } | undefined;
    const meta: TemplateMeta = own.success ? own.data : {
      name: declared?.label ?? titleOf(folder),
      description: declared?.description ?? (typeof pkg?.description === "string" ? pkg.description.slice(0, 160) : ""),
      kind: declared?.kind ?? "next",
      image: undefined,
    };
    if (!TEMPLATE_KINDS.includes(meta.kind)) {
      console.warn(`[templates] ${a.pkg.name}'s ${folder} is a ${meta.kind} template, which files alone can't start.`);
      continue;
    }
    const { [TEMPLATE_JSON]: _meta, ...files } = all;
    seen.add(slug);
    const image = own.success && own.data.image ? `${folder}/${own.data.image}` : declared?.image;
    out.push({
      spec: a.pkg.id,
      slug,
      name: meta.name,
      description: meta.description,
      kind: meta.kind,
      instant: meta.kind === "next" && onWarmStarter(pkg && typeof pkg === "object" ? pkg : null),
      packageLabel: a.label,
      ...(image ? { image } : {}),
      fileCount: Object.keys(files).length,
      bytes: Object.values(files).reduce((n, b) => n + b.length, 0),
      folder,
      files,
    });
  }
  return out;
}

async function found(store?: ExtensionStore) {
  return (await activePackages(store)).flatMap(templatesOf);
}

/** Every template the installed packages that are on offer, with the parts the person left on. */
export async function listTemplates(store?: ExtensionStore): Promise<TemplateInfo[]> {
  return (await found(store)).map(({ folder: _f, files: _x, ...t }) => t);
}

/** A template's files, by the package's spec (pinned or not) and the template's slug. */
export async function templateFiles(spec: string, templateSlug: string, store?: ExtensionStore) {
  const src = parseSource(spec);
  if (!src) throw new Error("That isn't a package link Noveo knows.");
  const id = packageId(src);
  const all = await found(store);
  const t = all.find((x) => x.spec === id && x.slug === templateSlug);
  if (!t) {
    if (!all.some((x) => x.spec === id)) throw new Error(`${id} isn't installed, or it's turned off.`);
    throw new Error(`${id} has no template called ${templateSlug}.`);
  }
  return t;
}

/** Makes a new project from an installed package's template, and opens it. */
export async function installTemplate(spec: string, templateSlug: string, opts: { name: string; log: (l: string) => void }): Promise<void> {
  const t = await templateFiles(spec, templateSlug);
  const { MAX_BYTES } = await import("@/importDir");
  if (t.bytes > MAX_BYTES) throw new Error(`${t.name} is ${(t.bytes / 2 ** 20).toFixed(0)} MiB; the limit is ${MAX_BYTES / 2 ** 20} MiB.`);
  const name = opts.name.trim() || t.name;
  const entries = Object.entries(t.files);

  if (t.kind === "next") {
    const [{ newProjectFrom, writeFiles }, { APP_DIR }] = await Promise.all([import("@/importDir"), import("@/linux")]);
    const picked = entries.map(([path, bytes]) => ({ path, size: bytes.length, file: async () => new File([bytes as BlobPart], path.split("/").at(-1)!) }));
    await newProjectFrom(name, async (log) => {
      log(`Copying ${t.name} from ${t.packageLabel} (${entries.length} files)…`);
      await writeFiles(picked, APP_DIR, () => {});
    }, { install: !t.instant, log: opts.log });
    return;
  }

  // Another Node framework: its project starts from a tar of the files, like its own starter (src/frameworkProject.ts).
  const [{ packTar }, { createProject }, { projectChanged }] = await Promise.all([import("modern-tar"), import("@/linux"), import("@/ui/factory")]);
  opts.log(`Creating project “${name}” from ${t.name}…`);
  const tar = await packTar(entries.map(([path, body]) => ({ header: { name: `./${path}`, size: body.length, mode: 0o644, type: "file" as const }, body })));
  await createProject(name, { kind: t.kind as NodeKind, tar });
  await projectChanged();
  opts.log("Opened.");
}
