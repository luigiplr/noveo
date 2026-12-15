// Builds for hosts that take build output (Cloudflare Workers), run in the guest on a copy
// of the app, so the running `next dev` and its .next are never touched:
//   /home/user/.v0id-deploy/<copy of the app's own files>, node_modules -> the app's.
// The build runs in the background; its log is tailed into the deploy log.
import { APP_DIR, exec, guestExec, holdSnapshots, readFile } from "@/linux";
import { GUEST_BUN } from "@/guestBun";
import { shellEnv } from "./envVars";
import { collectSource, deployNextConfig } from "./source";
import { DeployError, type BuildOutput, type DeployContext, type Guest, type SourceFile, type WranglerConfig } from "./types";

export const BUILD_DIR = "/home/user/.v0id-deploy";
const LOG = "/tmp/v0id-deploy.log";
const EXIT = "/tmp/v0id-deploy.exit";
const PID = "/tmp/v0id-deploy.pid";
/** The build's NEXT_PUBLIC_* variables, in guest memory (tmpfs) for the build only; never in the copy. */
const ENV = "/tmp/v0id-deploy.env";
const COMPAT_DATE = "2026-11-25";

const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const put = (path: string, content: string) => `echo '${b64(content)}' | base64 -d > ${path}`;

/** The config files for each kind of build, written into the copy. */
function configFor(kind: "static" | "vinext", name: string): string[] {
  if (kind === "static") {
    // A static export (out/), resolved against the app's node_modules through the symlink.
    return [put("next.config.mjs", deployNextConfig(`  output: "export",\n  images: { unoptimized: true },\n  trailingSlash: true,\n  turbopack: { root: "/home/user" },\n  outputFileTracingRoot: "/home/user",`))];
  }
  return [
    put("next.config.mjs", deployNextConfig()),
    "rm -f next.config.js next.config.ts",
    put(
      "vite.config.mjs",
      `import { defineConfig } from "vite";
import vinext from "vinext";
import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig({
  plugins: [vinext(), cloudflare({ viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] } })],
});
`,
    ),
    "mkdir -p worker",
    put("worker/index.js", `import handler from "vinext/server/app-router-entry";\nexport default handler;\n`),
    put(
      "wrangler.jsonc",
      JSON.stringify({ name, main: "./worker/index.js", compatibility_date: COMPAT_DATE, compatibility_flags: ["nodejs_compat"], assets: { binding: "ASSETS", not_found_handling: "none" } }, null, 2),
    ),
  ];
}

async function sh(command: string, timeout = 120_000) {
  const r = await exec(command, timeout);
  if (r.code !== 0) throw new DeployError(r.output.trim().slice(-800) || `exit ${r.code}`);
  return r.output;
}

async function runBuild(kind: "static" | "vinext", name: string, ctx: Pick<DeployContext, "log" | "progress" | "signal">, env: Record<string, string>) {
  // The variables `next build` inlines go in through the environment, from a file in guest
  // memory the script sources, never through a file in the copy (its .env* are left out).
  await exec(`rm -f ${ENV}`, 10_000);
  if (Object.keys(env).length) {
    holdSnapshots(); // a snapshot would save them with the guest's memory
    const w = await guestExec("sh", ["-c", 'umask 077 && cat > "$1"', "sh", ENV], { input: shellEnv(env), timeoutMs: 20_000 });
    if (w.exitCode !== 0) throw new DeployError("Couldn't pass the variables to the build.");
  }
  try {
    await watchBuild(kind, name, ctx);
  } finally {
    await exec(`rm -f ${ENV}`, 10_000).catch(() => {});
  }
}

async function watchBuild(kind: "static" | "vinext", name: string, ctx: Pick<DeployContext, "log" | "progress" | "signal">) {
  // Through Bun: the launchers are `#!/usr/bin/env node` scripts, and Linux has no Node (src/guestBun.ts).
  const cmd = `${GUEST_BUN} --bun node_modules/.bin/${kind === "static" ? "next" : "vinext"} build`;
  const script = [
    "set -e",
    `echo $$ > ${PID}`,
    `rm -rf ${BUILD_DIR} && mkdir -p ${BUILD_DIR}`,
    `cd ${APP_DIR}`,
    `find . -mindepth 1 -maxdepth 1 ! -name node_modules ! -name .next ! -name out ! -name dist ! -name .git ! -name '.env*' -exec cp -a {} ${BUILD_DIR}/ \\;`,
    `ln -s ${APP_DIR}/node_modules ${BUILD_DIR}/node_modules`,
    `cd ${BUILD_DIR}`,
    ...configFor(kind, name),
    `if [ -f ${ENV} ]; then set -a; . ${ENV}; set +a; fi`,
    `echo "$ ${cmd}"`,
    `NEXT_TELEMETRY_DISABLED=1 ${cmd}`,
  ].join("\n");
  const start = () => sh(`rm -f ${LOG} ${EXIT} ${PID}; ${put("/tmp/v0id-deploy.sh", script)}; (setsid nohup sh -c 'sh /tmp/v0id-deploy.sh > ${LOG} 2>&1; echo $? > ${EXIT}' > /dev/null 2>&1 &)`);
  await start();
  ctx.log(`Building in Linux: ${cmd} (a copy in ${BUILD_DIR}; the emulated CPU makes this take a few minutes)`, "step");
  ctx.progress("Building", null);
  let seen = 0;
  let started = Date.now();
  let retried = false;
  const onAbort = () => void exec(`kill -TERM -- -$(cat ${PID}) 2>/dev/null; kill -TERM $(cat ${PID}) 2>/dev/null; echo 143 > ${EXIT}`, 10_000);
  ctx.signal.addEventListener("abort", onAbort, { once: true });
  try {
    for (;;) {
      const out = await sh(`if [ -f ${LOG} ]; then S=$(wc -c < ${LOG}); tail -c +${seen + 1} ${LOG} | head -c 12000; else S=-1; fi; echo; echo "@@$S@@$(cat ${EXIT} 2>/dev/null)"`, 30_000);
      const m = out.match(/@@(-?\d+)@@(\d*)\s*$/);
      if (m?.[1] === "-1") {
        // The background job never started (seen once on a busy guest): start it again, once.
        if (Date.now() - started > 20_000) {
          if (retried) throw new DeployError("The build didn't start in Linux.", "Open the Linux tab to check the guest is responsive, then deploy again.");
          retried = true;
          started = Date.now();
          ctx.log("The build hadn't started; starting it again.", "warn");
          await start();
        }
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      const chunk = out.slice(0, m ? m.index : undefined).replace(/\n$/, "");
      for (const line of chunk.split("\n")) if (line.trim()) ctx.log(line.replace(/\r/g, ""), "build");
      const size = Number(m?.[1] ?? 0);
      seen = Math.min(size, seen + 12000);
      if (m?.[2] && seen >= size) {
        const code = Number(m[2]);
        if (ctx.signal.aborted) throw new DeployError("Cancelled.");
        if (code !== 0) throw new DeployError(`The build failed (exit ${code}).`, kind === "static" ? "A static export can't use server actions, route handlers that read the request, or dynamic routes without generateStaticParams." : undefined);
        return;
      }
      if (ctx.signal.aborted) throw new DeployError("Cancelled.");
      await new Promise((r) => setTimeout(r, 1500));
    }
  } finally {
    ctx.signal.removeEventListener("abort", onAbort);
  }
}

// The files collectSource ships (node_modules, build output, VCS, logs and .env left out),
// hashed in the guest in one call: paths and contents, so a rename counts too.
const PRUNE = ["node_modules", ".next", ".git", "out", "dist", "build", ".vercel", ".wrangler", ".turbo", ".factory", ".next-deploy"];
const FINGERPRINT =
  `find . \\( ${PRUNE.map((d) => `-path ./${d}`).join(" -o ")} \\) -prune -o -type f ` +
  `! -name '*.log' ! -name .DS_Store ! -name '.env' ! -name '.env.*' ! -name package-lock.json ! -name next-env.d.ts -print ` +
  `| LC_ALL=C sort | tr '\\n' '\\0' | xargs -0 -r md5sum | md5sum`;

export const linuxGuest: Guest = {
  source: (ctx) => collectSource(ctx),
  async fingerprint() {
    const r = await exec(FINGERPRINT, 60_000);
    const hash = r.output.trim().split("\n").at(-1)?.split(/\s/)[0];
    return r.code === 0 && hash && /^[0-9a-f]{32}$/.test(hash) ? hash : undefined;
  },
  async migrations(dir) {
    if (!/^[\w./-]+$/.test(dir)) return [];
    const r = await exec(`ls ${dir} 2>/dev/null | grep '\\.sql$' || true`, 15_000);
    const names = r.output.split("\n").map((n) => n.trim()).filter(Boolean);
    return Promise.all(names.map(async (name) => ({ name, text: (await readFile(`${dir}/${name}`)) ?? "" })));
  },
  async folder(dir) {
    if (!/^[\w./-]+$/.test(dir)) return [];
    const r = await exec(`find ${dir} -type f -not -path '*/node_modules/*' -size -2M 2>/dev/null | head -500 || true`, 20_000);
    const paths = r.output.split("\n").map((n) => n.trim()).filter(Boolean);
    const files = await Promise.all(paths.map(async (path) => ({ path, text: await readFile(path) })));
    return files.filter((f): f is { path: string; text: string } => f.text !== null);
  },
  async hasVinext() {
    const r = await exec("test -x node_modules/.bin/vinext && test -d node_modules/@cloudflare/vite-plugin && test -d node_modules/vite", 20_000);
    return r.code === 0;
  },
  async build(kind, { name, ctx, env }): Promise<BuildOutput> {
    await runBuild(kind, name, ctx, env ?? {});
    if (kind === "static") {
      const assets = await collectSource(ctx, { root: `${BUILD_DIR}/out` });
      return { kind, assets };
    }
    const wranglerText = await sh(`cat ${BUILD_DIR}/dist/server/wrangler.json`, 20_000);
    let wrangler: WranglerConfig;
    try { wrangler = JSON.parse(wranglerText) as WranglerConfig; } catch { throw new DeployError("vinext's build left no readable dist/server/wrangler.json."); }
    const server = await collectSource(ctx, { root: `${BUILD_DIR}/dist/server` });
    const assetsDir = `${BUILD_DIR}/dist/server/${wrangler.assets?.directory ?? "../client"}`;
    const assets: SourceFile[] = await collectSource(ctx, { root: assetsDir }).catch(() => []);
    return { kind, assets, server, wrangler };
  },
};
