// The app's own files, read byte for byte from the guest (/home/user/app), without
// node_modules or build output, and made ready for a host: the factory's dev-only
// next.config (basePath /preview, the panel's allowed origins) is swapped for a plain one,
// and package.json gets the build/start scripts hosts run.
import { exec, listFiles, readFile } from "@/linux";
import { DeployError, type DeployContext, type SourceFile } from "./types";

/** Paths never shipped: build output, VCS, local tooling, secrets. */
const SKIP = [
  /^\.git\//, /^out\//, /^dist\//, /^build\//, /^\.vercel\//, /^\.wrangler\//, /^\.turbo\//, /^\.factory\//,
  /(^|\/)\.DS_Store$/, /\.log$/, /^\.next-deploy\//,
];
const isEnv = (p: string) => /(^|\/)\.env($|\.)/.test(p);
const TEXT = /\.(m?[jt]sx?|cjs|json|css|scss|sass|less|html?|md|mdx|txt|svg|ya?ml|toml|xml|csv|map|gitignore|npmrc|prettierrc|eslintrc)$|(^|\/)(\.[a-z]+rc|[A-Z]+|Dockerfile|Procfile)$/i;
const MAX_TOTAL = 60 * 2 ** 20;
const MAX_FILE = 25 * 2 ** 20;

const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
const enc = new TextEncoder();

/** Sizes of the given app-relative paths (one `stat` per batch of files). */
async function sizes(paths: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (let i = 0; i < paths.length; i += 150) {
    const batch = paths.slice(i, i + 150);
    const r = await exec(`stat -c '%s %n' -- ${batch.map(q).join(" ")}`, 60_000);
    for (const line of r.output.split("\n")) {
      const m = line.match(/^(\d+) (.+)$/);
      if (m) out.set(m[2]!, Number(m[1]));
    }
  }
  return out;
}

/** A binary file, in base64 slices small enough for exec's output (12 KiB each). */
async function readBytes(path: string, size: number, signal: AbortSignal): Promise<Uint8Array> {
  const CHUNK = 12_288;
  const out = new Uint8Array(size);
  for (let off = 0, i = 0; off < size; off += CHUNK, i++) {
    if (signal.aborted) throw new DeployError("Cancelled.");
    const r = await exec(`dd if=${q(path)} bs=${CHUNK} skip=${i} count=1 2>/dev/null | base64 | tr -d '\\n'`, 60_000);
    if (r.code !== 0) throw new DeployError(`Could not read ${path}.`);
    const bin = atob(r.output.trim());
    for (let j = 0; j < bin.length; j++) out[off + j] = bin.charCodeAt(j);
  }
  return out;
}

/** Every file of the open app, as bytes. */
export async function collectSource(ctx: Pick<DeployContext, "log" | "progress" | "signal">, opts: { root?: string } = {}): Promise<SourceFile[]> {
  const listed = opts.root ? await listUnder(opts.root) : await listFiles();
  const skippedEnv = listed.filter(isEnv);
  const paths = listed.filter((p) => !isEnv(p) && !SKIP.some((re) => re.test(p)));
  if (skippedEnv.length) ctx.log(`Left out ${skippedEnv.join(", ")}: set those variables in the host's dashboard instead.`, "warn");
  if (!paths.length) throw new DeployError("The app has no files to deploy.");
  const prefix = opts.root ? `${opts.root.replace(/\/+$/, "")}/` : "";
  const size = await sizes(paths.map((p) => prefix + p));
  let total = 0;
  const files: SourceFile[] = [];
  for (const [i, path] of paths.entries()) {
    if (ctx.signal.aborted) throw new DeployError("Cancelled.");
    ctx.progress("Reading files", i / paths.length);
    const full = prefix + path;
    const n = size.get(full) ?? 0;
    if (n > MAX_FILE) throw new DeployError(`${path} is ${(n / 2 ** 20).toFixed(1)} MiB; files over 25 MiB aren't deployed from the tab.`);
    total += n;
    if (total > MAX_TOTAL) throw new DeployError("The app is over 60 MiB without node_modules; that's more than a deploy from the tab carries.");
    let bytes: Uint8Array | null = null;
    if (!opts.root && TEXT.test(path)) {
      const text = await readFile(path);
      if (text !== null) {
        const b = enc.encode(text);
        if (b.length === n) bytes = b; // valid UTF-8, unchanged by decoding
      }
    }
    files.push({ path, bytes: bytes ?? (n ? await readBytes(opts.root ? full : `./${path}`, n, ctx.signal) : new Uint8Array()) });
  }
  ctx.progress("Reading files", 1);
  ctx.log(`Read ${files.length} files (${fmtBytes(total)}) from the app.`);
  return files;
}

/** Files under an absolute guest directory (a build's output), relative to it. */
async function listUnder(root: string): Promise<string[]> {
  const r = await exec(`cd ${q(root)} && find . -type f | sed 's|^\\./||'`, 60_000);
  if (r.code !== 0) throw new DeployError(`${root} is missing: ${r.output.trim().slice(0, 300)}`);
  return r.output.split("\n").map((l) => l.trim()).filter(Boolean).sort();
}

export const fmtBytes = (n: number) => (n < 1024 ? `${n} B` : n < 2 ** 20 ? `${(n / 1024).toFixed(1)} KiB` : `${(n / 2 ** 20).toFixed(1)} MiB`);

/** The next.config a host builds with: the factory's own is for the panel only. */
export function deployNextConfig(extra = "") {
  return `/** @type {import('next').NextConfig} */
export default {${extra ? `\n${extra}\n` : ""}};
`;
}

const FACTORY_CONFIG = /basePath:\s*["']\/preview["']/;

/**
 * The files as a host should build them. `next.config.*` loses the factory's dev-only
 * settings; a Next.js package.json gains `build` and `start` scripts when it has none. An Expo
 * app's app.json loses the preview's base path (experiments.baseUrl, src/frameworks.ts).
 */
export function forHost(files: SourceFile[], log: DeployContext["log"], configExtra = "", kind = "next"): SourceFile[] {
  const dec = new TextDecoder();
  return files.map((f) => {
    if (kind === "expo" && f.path === "app.json") return { path: f.path, bytes: enc.encode(expoAppJson(dec.decode(f.bytes))) };
    if (kind !== "next") return f;
    if (/^next\.config\.(mjs|js|ts)$/.test(f.path)) {
      const text = dec.decode(f.bytes);
      if (FACTORY_CONFIG.test(text) || configExtra) {
        if (!FACTORY_CONFIG.test(text)) log(`Replaced ${f.path} with a deploy config (${configExtra.trim()}).`, "warn");
        return { path: "next.config.mjs", bytes: enc.encode(deployNextConfig(configExtra)) };
      }
      return f;
    }
    if (f.path === "package.json") {
      try {
        const pkg = JSON.parse(dec.decode(f.bytes));
        pkg.scripts = { ...pkg.scripts };
        if (/-p\s+\d+/.test(pkg.scripts.dev ?? "")) pkg.scripts.dev = String(pkg.scripts.dev).replace(/\s+-p\s+\d+/, "");
        pkg.scripts.build ??= "next build";
        pkg.scripts.start ??= "next start";
        return { path: f.path, bytes: enc.encode(JSON.stringify(pkg, null, 2) + "\n") };
      } catch {
        throw new DeployError("package.json isn't valid JSON.");
      }
    }
    return f;
  });
}

/** app.json without experiments.baseUrl: the preview serves the app at /preview, a host at the root. */
function expoAppJson(text: string): string {
  try {
    const app = JSON.parse(text);
    const exp = app?.expo?.experiments;
    if (!exp || !("baseUrl" in exp)) return text;
    delete exp.baseUrl;
    return JSON.stringify(app, null, 2) + "\n";
  } catch {
    throw new DeployError("app.json isn't valid JSON.");
  }
}

/** Lowercase letters, digits and dashes, as every host's project names allow. */
export function slug(name: string, max = 58) {
  const s = name.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").replace(/[\s_]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  return (s || "noveo-app").slice(0, max).replace(/-$/, "");
}
