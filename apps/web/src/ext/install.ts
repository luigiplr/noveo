// Installing a package, in two steps so the person always sees what it asks before anything is
// kept: prepareInstall pins the source (the newest compatible npm version, or the default
// branch's head), fetches and checks it, and returns what the permission screen shows;
// confirmInstall stores it with what the person granted. Nothing installs on its own: an
// install link only opens the screen (./deepLink.ts).
import { fetchGitPackage, fetchPackage, gitFiles, gitHead, latestCompatible, REVIEWED, versionInfo, type CatalogOptions } from "./catalog";
import { isCompatible, parseManifest, requested, type Grant } from "./manifest";
import { resolveParts, type PartFilter } from "./parts";
import { partFilePaths } from "./partFiles";
import { formatSource, parseSource } from "./source";
import type { Verified } from "./store";

export type Prepared = Verified & {
  /** What it asks for; the screen grants all or some of it. */
  asks: Grant;
  compatible: boolean;
  /** In featured.json: someone at Noveo read this exact pin. */
  reviewed: boolean;
};

const decoder = new TextDecoder();

/** Pins, fetches and checks a package from a spec (pinned or not). Throws with a plain reason. */
export async function prepareInstall(spec: string, opts: CatalogOptions = {}): Promise<Prepared> {
  const src = parseSource(spec);
  if (!src) throw new Error("That isn't a package link Noveo knows.");
  if (src.kind === "npm") {
    const info = src.version ? await versionInfo(src.name, src.version, opts) : await latestCompatible(src.name, opts);
    if (!info) throw new Error(`No version of ${src.name} runs on this Noveo.`);
    if (!info.manifest.ok) throw new Error(`${src.name}'s package.json has problems: ${info.manifest.errors.slice(0, 3).join("; ")}`);
    const files = await fetchPackage(info, opts);
    const manifest = info.manifest.manifest;
    const parts = resolveParts(manifest, [...files.keys()]);
    const source = { kind: "npm" as const, name: src.name, version: info.version };
    return {
      source, name: manifest.name, version: info.version, integrity: info.integrity, manifest, parts,
      // Every part's files, from the checked tarball: nothing is fetched again later.
      bundles: Object.fromEntries(partFilePaths(parts, files.keys()).map((p) => [p, files.get(p)!])),
      asks: requested(manifest), compatible: info.compatible, reviewed: REVIEWED.includes(formatSource(source)),
    };
  }
  const head = src.ref ? null : await gitHead(src.owner, src.repo, opts);
  if (head?.archived) throw new Error(`${src.owner}/${src.repo} is archived.`);
  const g = { owner: src.owner, repo: src.repo, ref: src.ref ?? head!.sha, subdir: src.subdir };
  const tree = await gitFiles(g, opts);
  const pkg = await fetchGitPackage(g, ["package.json"], tree, opts);
  let json: unknown;
  try { json = JSON.parse(decoder.decode(pkg.get("package.json"))); } catch { throw new Error("Its package.json isn't valid JSON."); }
  const checked = parseManifest(json);
  if (!checked.ok) throw new Error(`Its package.json has problems: ${checked.errors.slice(0, 3).join("; ")}`);
  const manifest = checked.manifest;
  const parts = resolveParts(manifest, [...tree.keys()]);
  const bundles = await fetchGitPackage(g, partFilePaths(parts, tree.keys()), tree, opts);
  const source = { kind: "git" as const, host: "github.com" as const, ...g };
  return {
    source, name: manifest.name, version: manifest.version, integrity: g.ref, manifest, parts,
    bundles: Object.fromEntries(bundles),
    asks: requested(manifest), compatible: isCompatible(manifest), reviewed: REVIEWED.includes(formatSource(source)),
  };
}

/** Keeps a prepared package with what the person granted (and the parts they left on). */
export async function confirmInstall(p: Prepared, grant: Grant, filter?: PartFilter) {
  if (!p.compatible) throw new Error(`${p.name} needs a newer Noveo.`);
  const { extensionStore } = await import("./store");
  return (await extensionStore()).install(p, grant, filter);
}
