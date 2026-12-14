// The security check: reads the app's files from the guest, the variables a deploy would send
// (src/deploy/env.ts), and, when one is connected, the Supabase project; runs the scanners
// in this folder; returns one report. Runs in the tab. The only calls out are OSV's
// vulnerability database (package names and versions) and the visitor's own Supabase project.
// Neither gets the code or a secret.
import { guestExec, listFiles, openProjectId, readFile } from "@/linux";
import { netFetch } from "@/net";
import { clientFiles } from "./client";
import { codeFindings } from "./code";
import { directDeps, osvFindings, parseLockfile } from "./deps";
import { envFileFindings, gitignoreFindings, publicEnvFindings, publicEnvInCode, secretFindings } from "./exposure";
import { dedupe, sortFindings } from "./report";
import type { SecretHit } from "./secrets";
import type { Finding, Report, SourceText } from "./types";

export type { Finding, Level, Report } from "./types";

// Text the scanners read. Lockfiles are read on their own; images and fonts can't hold code.
const TEXT = /\.(m?[jt]sx?|cjs|json|html?|md|mdx|txt|ya?ml|toml|xml|sql|sh)$|(^|\/)\.env(\.[\w.-]+)?$|(^|\/)\.npmrc$/i;
const SKIP = /(^|\/)(pnpm-lock\.yaml|bun\.lock|package-lock\.json|yarn\.lock)$|\.map$/;
const MAX_BYTES = 400_000;
const LOCKFILES = ["pnpm-lock.yaml", "bun.lock", "package-lock.json", "yarn.lock"];

/** The app's text files in a few guest calls: each record is \x1e path \x1f content. */
async function readSources(paths: string[], signal?: AbortSignal): Promise<SourceText[]> {
  const out: SourceText[] = [];
  const dec = new TextDecoder();
  const script = `for f; do s=$(wc -c < "$f" 2>/dev/null) || continue; [ "$s" -le ${MAX_BYTES} ] || continue; printf '\\036%s\\037' "$f"; cat -- "$f"; done`;
  for (let i = 0; i < paths.length; i += 200) {
    signal?.throwIfAborted();
    const r = await guestExec("sh", ["-c", script, "sh", ...paths.slice(i, i + 200)], { timeoutMs: 60_000 });
    for (const rec of dec.decode(r.stdout).split("\x1e").slice(1)) {
      const cut = rec.indexOf("\x1f");
      if (cut > 0) out.push({ path: rec.slice(0, cut), text: rec.slice(cut + 1) });
    }
  }
  return out;
}

async function supabaseCheck(ran: string[], skipped: string[]): Promise<Finding[]> {
  const { currentLink, savedToken } = await import("@/backend/connect");
  const link = await currentLink();
  if (link?.provider !== "supabase") return [];
  const token = await savedToken("supabase");
  if (!token) { skipped.push("Supabase, since there's no access token in Settings"); return []; }
  const { canReachBlocked } = await import("@/deploy/reach");
  if (!(await canReachBlocked())) { skipped.push("Supabase, which needs the Noveo Network extension or Noveo Relay to reach its API"); return []; }
  const api = await import("@/backend/supabase");
  const { supabaseFindings } = await import("./supabase");
  try {
    const r = await supabaseFindings((sql) => api.supabaseQuery(token, link.id, sql), () => api.supabaseSecurityLints(token, link.id) as Promise<never>);
    ran.push(`Supabase ${link.name}: row-level security and policies on public tables${r.advisor ? ", and Supabase's security advisor" : ""}`);
    return r.findings;
  } catch (e) {
    skipped.push(`Supabase (${String((e as Error).message ?? e).slice(0, 120)})`);
    return [];
  }
}

async function depsCheck(files: SourceText[], ran: string[], skipped: string[], signal?: AbortSignal): Promise<Finding[]> {
  let lock: { file: string; text: string } | null = null;
  for (const file of LOCKFILES) {
    const text = await readFile(file);
    if (text) { lock = { file, text }; break; }
  }
  if (!lock) { skipped.push("dependencies, since there's no lockfile"); return []; }
  const pkgs = parseLockfile(lock.file, lock.text);
  const direct = directDeps(files.find((f) => f.path === "package.json")?.text ?? null);
  try {
    const timeout = AbortSignal.timeout(20_000);
    const found = await osvFindings(pkgs, direct, netFetch, signal ? AbortSignal.any([signal, timeout]) : timeout);
    ran.push(`${pkgs.length} packages against OSV's vulnerability database`);
    return found;
  } catch (e) {
    if (signal?.aborted) throw e;
    skipped.push("dependencies, since OSV's vulnerability database didn't answer");
    return [];
  }
}

/** Runs every check on the open project. */
export async function runSecurityCheck(opts: { signal?: AbortSignal } = {}): Promise<Report> {
  const { signal } = opts;
  const ran: string[] = [];
  const skipped: string[] = [];
  const paths = (await listFiles()).filter((p) => (TEXT.test(p) || p.startsWith("public/")) && !SKIP.test(p) && !/\.(png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|mp[34]|webm|pdf|wasm)$/i.test(p));
  const files = await readSources(paths, signal);
  const { secretsIn, secretKind } = await import("./secrets"); // secretlint, only when checking
  const hits: SecretHit[] = [];
  for (const f of files) {
    signal?.throwIfAborted();
    if (!f.text.includes("\0")) hits.push(...(await secretsIn(f)));
  }
  const client = clientFiles(files, files.find((f) => f.path === "tsconfig.json" || f.path === "jsconfig.json")?.text);
  const gitignore = files.find((f) => f.path === ".gitignore")?.text ?? null;
  const { loadDeployEnv } = await import("@/deploy/env");
  const env = (await loadDeployEnv(openProjectId() ?? "default").catch(() => ({ env: {} as Record<string, string> }))).env;
  ran.push(`${files.length} files for keys and tokens (secretlint's rules), and which of them reach the browser`, "the variables a deploy sends", ".env files and .gitignore", "route handlers, server actions, raw HTML, SQL and CORS");
  const [db, deps] = await Promise.all([supabaseCheck(ran, skipped), depsCheck(files, ran, skipped, signal)]);
  const inCode = publicEnvInCode(files);
  const findings = dedupe([
    ...secretFindings(hits, client),
    ...inCode,
    ...(await publicEnvFindings(env, secretKind, new Set(inCode.map((f) => f.title.split(" ")[0])))),
    ...(await envFileFindings(files, gitignore, secretKind)),
    ...gitignoreFindings(gitignore),
    ...codeFindings(files),
    ...db,
    ...deps,
  ]);
  return { findings: sortFindings(findings), ran, skipped, files: files.length, at: Date.now() };
}
