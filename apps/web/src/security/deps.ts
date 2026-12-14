// Dependencies with known vulnerabilities, from OSV (https://osv.dev, Google's open database
// that merges GitHub's advisories and others). api.osv.dev answers browser requests from
// Noveo's origins (checked 2026-12-13 with a preflight from noveo.dev, v0id.dev and
// localhost), so the query goes straight from the tab with the package names and versions,
// nothing else. The lockfile says which versions are installed; package.json says which are
// direct. Pure apart from the fetch it's given, for `node --test`.
import type { Finding } from "./types";

export type Pkg = { name: string; version: string };

const SEMVER = /^\d+\.\d+\.\d+(?:[-+][\w.+-]*)?$/;
const keep = (out: Map<string, Pkg>, name: string, version: string) => {
  version = version.replace(/^npm:.*@/, "").replace(/\(.*$/, "");
  if (name && SEMVER.test(version)) out.set(`${name}@${version}`, { name, version });
};

/** Every installed package and version a lockfile lists (pnpm, bun, npm or yarn). */
export function parseLockfile(file: string, text: string): Pkg[] {
  const out = new Map<string, Pkg>();
  if (file === "package-lock.json") {
    try {
      const lock = JSON.parse(text) as { packages?: Record<string, { version?: string; name?: string }>; dependencies?: Record<string, { version?: string }> };
      for (const [path, p] of Object.entries(lock.packages ?? {})) {
        const name = p.name ?? path.slice(path.lastIndexOf("node_modules/") + 13);
        if (path && p.version) keep(out, name, p.version);
      }
      for (const [name, p] of Object.entries(lock.dependencies ?? {})) if (p.version) keep(out, name, p.version);
    } catch {}
  } else if (file === "pnpm-lock.yaml") {
    // v9: "  next@15.1.0:" or "  '@scope/x@1.0.0(react@19.0.0)':" under packages:/snapshots:; v6: "  /next@14.0.0:".
    for (const m of text.matchAll(/^ {2}['"]?\/?((?:@[^@/\s'"]+\/)?[^@/\s'"]+)[@/](\d[^:'"\s(]*)/gm)) keep(out, m[1]!, m[2]!);
  } else if (file === "bun.lock") {
    // "next": ["next@15.1.0", "", {…}, "sha512-…"]
    for (const m of text.matchAll(/\[\s*"((?:@[^"@/]+\/)?[^"@]+)@([^"]+)"/g)) keep(out, m[1]!, m[2]!);
  } else if (file === "yarn.lock") {
    for (const m of text.matchAll(/^"?((?:@[^@/\s"]+\/)?[^@\s"]+)@[^\n]*:\n\s+version:?\s+"?([^"\n]+)"?/gm)) keep(out, m[1]!, m[2]!);
  }
  return [...out.values()];
}

/** The dependencies package.json names, with the line each is on. */
export function directDeps(packageJson: string | null): Map<string, number> {
  const out = new Map<string, number>();
  if (!packageJson) return out;
  try {
    const pkg = JSON.parse(packageJson) as Record<string, Record<string, string> | undefined>;
    const lines = packageJson.split("\n");
    for (const name of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.optionalDependencies })) {
      out.set(name, Math.max(1, lines.findIndex((l) => l.includes(`"${name}"`)) + 1));
    }
  } catch {}
  return out;
}

/** -1, 0 or 1. Numeric x.y.z, then a release above its prereleases; enough for "fixed in". */
export function compareVersions(a: string, b: string): number {
  const [ma = "", pa = ""] = a.split("-", 2);
  const [mb = "", pb = ""] = b.split("-", 2);
  const x = ma.split(".").map(Number), y = mb.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0) ? -1 : 1;
  if (pa === pb) return 0;
  if (!pa) return 1;
  if (!pb) return -1;
  return pa < pb ? -1 : 1;
}

type Vuln = {
  id: string;
  summary?: string;
  aliases?: string[];
  withdrawn?: string;
  database_specific?: { severity?: string };
  affected?: { package?: { name?: string; ecosystem?: string }; ranges?: { type: string; events: { introduced?: string; fixed?: string }[] }[] }[];
};

const RANK: Record<string, number> = { CRITICAL: 4, HIGH: 3, MODERATE: 2, MEDIUM: 2, LOW: 1 };

/** The fixed version of the range that holds `version`, if OSV gives one. */
export function fixedIn(v: Vuln, pkg: Pkg): string | null {
  let best: string | null = null;
  for (const a of v.affected ?? []) {
    if (a.package?.name !== pkg.name || a.package?.ecosystem !== "npm") continue;
    for (const r of a.ranges ?? []) {
      if (r.type !== "SEMVER" && r.type !== "ECOSYSTEM") continue;
      let introduced: string | null = null;
      for (const e of r.events) {
        if (e.introduced !== undefined) introduced = e.introduced;
        if (e.fixed && introduced !== null && (introduced === "0" || compareVersions(introduced, pkg.version) <= 0) && compareVersions(pkg.version, e.fixed) < 0) {
          if (!best || compareVersions(e.fixed, best) > 0) best = e.fixed;
        }
      }
    }
  }
  return best;
}

/** One finding per vulnerable package: its worst advisory and the version that fixes them all. */
export function depFindings(pkgs: Pkg[], vulns: Vuln[][], direct: Map<string, number>): Finding[] {
  const out: (Finding & { rank: number })[] = [];
  pkgs.forEach((pkg, i) => {
    const list = (vulns[i] ?? []).filter((v) => !v.withdrawn);
    if (!list.length) return;
    const worst = list.reduce((a, b) => ((RANK[b.database_specific?.severity ?? ""] ?? 0) > (RANK[a.database_specific?.severity ?? ""] ?? 0) ? b : a));
    const rank = RANK[worst.database_specific?.severity ?? ""] ?? 0;
    const fixes = list.map((v) => fixedIn(v, pkg));
    const fix = fixes.every(Boolean) ? fixes.reduce((a, b) => (compareVersions(b!, a!) > 0 ? b : a)) : null;
    const line = direct.get(pkg.name);
    const isDirect = line !== undefined;
    const level = isDirect ? (rank >= 4 ? "must" : rank >= 3 ? "should" : "note") : rank >= 3 ? "should" : "note";
    const severity = (worst.database_specific?.severity ?? "unrated").toLowerCase();
    const cve = worst.aliases?.find((a) => a.startsWith("CVE-")) ?? worst.id;
    const n = list.length;
    out.push({
      rank,
      check: "deps", level, ...(isDirect ? { file: "package.json", line } : {}),
      title: `${pkg.name} ${pkg.version} has ${n === 1 ? "a known vulnerability" : `${n} known vulnerabilities`}`,
      detail: `The worst is ${severity}: ${(worst.summary ?? cve).replace(/\.$/, "")} (${cve}).${fix ? ` Fixed in ${fix}.` : ""}${isDirect ? "" : " It comes in through another package."}`,
      fix: isDirect
        ? `Update ${pkg.name} to ${fix ? `${fix} or later` : "a version without these advisories"} in package.json, install, and check the app still builds.`
        : `${pkg.name} ${pkg.version} comes in through another package. Update the package that depends on it${fix ? `, or add an override to ${pkg.name}@${fix}` : ""}, then check the app still builds.`,
    });
  });
  return out.sort((a, b) => b.rank - a.rank).map(({ rank: _, ...f }) => f);
}

const OSV = "https://api.osv.dev/v1";

/** Queries OSV for the packages; returns the findings. Throws when OSV can't be reached. */
export async function osvFindings(pkgs: Pkg[], direct: Map<string, number>, net: typeof fetch, signal?: AbortSignal): Promise<Finding[]> {
  const list = pkgs.slice(0, 1000); // querybatch's limit
  if (!list.length) return [];
  const res = await net(`${OSV}/querybatch`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ queries: list.map((p) => ({ package: { name: p.name, ecosystem: "npm" }, version: p.version })) }),
    signal,
  });
  if (!res.ok) throw new Error(`OSV answered ${res.status}.`);
  const batch = (await res.json()) as { results: { vulns?: { id: string }[] }[] };
  // The batch gives ids only; each advisory's details come one by one (cached by OSV's CDN).
  const ids = [...new Set(batch.results.flatMap((r) => (r.vulns ?? []).map((v) => v.id)))].slice(0, 150);
  const details = new Map<string, Vuln>();
  for (let i = 0; i < ids.length; i += 8) {
    await Promise.all(ids.slice(i, i + 8).map(async (id) => {
      const r = await net(`${OSV}/vulns/${encodeURIComponent(id)}`, { signal });
      if (r.ok) details.set(id, (await r.json()) as Vuln);
    }));
  }
  const vulns = batch.results.map((r) => (r.vulns ?? []).map((v) => details.get(v.id) ?? { id: v.id }));
  return depFindings(list, vulns, direct);
}
