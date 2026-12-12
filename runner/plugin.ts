// The turbo runner: real `next dev --turbopack` on this machine, for the full Next.js
// the tab cannot run (Turbopack exists only as native code, and the pod caps Wasm
// memory at 256 MB). The tab stays the source of truth: it mirrors every file the
// agent writes here, and the side panel loads the app through the dev server's
// same-origin /turbo proxy, HMR websocket included.
//
//   POST /__runner/files   {files: {path: content}, prune?}   write app files (paths relative to the app);
//                          prune: true also deletes the app files not listed (a full sync)
//   GET  /__runner/status                              {state, detail, log}
//   GET  /__runner/check?path=/                        {status, ms, errors, log} after fetching the page
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, resolve } from "node:path";
import type { Plugin } from "vite";

export const RUNNER_PORT = 3100;
const BASE = "/turbo";

// The runner owns these: the tab's copies are for the pod's starter, not for here.
const OWNED = new Set(["next.config.mjs", "next.config.js", "next.config.ts", "package-lock.json"]);
const DEPS = { next: "16.4.6", react: "19.2.9", "react-dom": "19.2.9" };

const NEXT_CONFIG = `/** @type {import('next').NextConfig} */
export default {
  basePath: ${JSON.stringify(BASE)},
  devIndicators: false,
  // This folder is the app, not the factory repo around it.
  turbopack: { root: import.meta.dirname },
  // Server actions check Origin against Host: the app is reached through the factory's origin.
  experimental: { serverActions: { allowedOrigins: ["localhost:5173", "127.0.0.1:5173"] } },
  // The factory page is cross-origin isolated, so the frame showing the app must
  // opt in too. credentialless still lets the app load images from other sites.
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
      { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
    ] }];
  },
};
`;

type State = "idle" | "installing" | "starting" | "ready" | "error";

/** next dev restarts itself when its config changes, so touch files only when they differ. */
function writeIfChanged(path: string, content: string) {
  if (existsSync(path) && readFileSync(path, "utf8") === content) return;
  writeFileSync(path, content);
}

/** next dev forks its server; stop the whole process group, not just the parent. */
function stop(child: ChildProcess | undefined) {
  if (!child?.pid) return;
  try { process.kill(-child.pid, "SIGTERM"); } catch { child.kill(); }
}

function portBusy() {
  try { return execFileSync("lsof", ["-ti", `tcp:${RUNNER_PORT}`, "-sTCP:LISTEN"], { encoding: "utf8" }).trim() !== ""; } catch { return false; }
}

/** A runner left by an earlier dev server (crash, restart) still holds the port: stop it if it is ours. */
function clearStale(app: string) {
  let pids: string[] = [];
  try { pids = execFileSync("lsof", ["-ti", `tcp:${RUNNER_PORT}`, "-sTCP:LISTEN"], { encoding: "utf8" }).split("\n").filter(Boolean); } catch { return; }
  for (const pid of pids) {
    let cwd = "";
    try { cwd = execFileSync("lsof", ["-a", "-p", pid, "-d", "cwd", "-Fn"], { encoding: "utf8" }).split("\n").find((l) => l.startsWith("n"))?.slice(1) ?? ""; } catch {}
    if (cwd === app) try { process.kill(Number(pid), "SIGTERM"); } catch {}
  }
}

type Runner = { state: State; detail: string; child?: ChildProcess; installing?: Promise<void>; starting?: Promise<void>; pkgDeps: string; log: string[] };

export function turboRunner(root: string): Plugin {
  const app = resolve(root, ".runner/app");
  // One runner per process: Vite re-evaluates this config on every restart, and a second
  // next dev would race the first for the port.
  const R: Runner = ((globalThis as any).__turboRunner ??= { state: "idle", detail: "", pkgDeps: "", log: [] });
  const log = R.log;
  const note = (line: string) => {
    for (const l of line.split("\n")) if (l.trim()) log.push(l.replace(/\x1b\[[0-9;]*m/g, ""));
    if (log.length > 400) log.splice(0, log.length - 400);
  };

  const run = (cmd: string, args: string[]) =>
    new Promise<void>((ok, fail) => {
      const p = spawn(cmd, args, { cwd: app, env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" } });
      p.stdout.on("data", (d) => note(String(d)));
      p.stderr.on("data", (d) => note(String(d)));
      p.on("exit", (code) => (code === 0 ? ok() : fail(new Error(`${cmd} ${args.join(" ")} exited ${code}`))));
    });

  function ensurePackageJson() {
    mkdirSync(app, { recursive: true });
    const path = join(app, "package.json");
    const pkg = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : { name: "app", private: true };
    pkg.scripts = { dev: `next dev --turbopack -H 127.0.0.1 -p ${RUNNER_PORT}` };
    pkg.dependencies = { ...(pkg.dependencies ?? {}), ...DEPS };
    delete pkg.dependencies["@next/swc-wasm-nodejs"]; // the pod's compiler; native here
    writeIfChanged(path, JSON.stringify(pkg, null, 2));
    writeIfChanged(join(app, "next.config.mjs"), NEXT_CONFIG);
    return JSON.stringify(pkg.dependencies);
  }

  async function install() {
    const deps = ensurePackageJson();
    if (deps === R.pkgDeps && existsSync(join(app, "node_modules/next"))) return;
    R.state = "installing";
    R.detail = "npm install (native, on this machine)";
    await run("npm", ["install", "--no-audit", "--no-fund", "--loglevel=error"]);
    R.pkgDeps = deps;
  }

  function start(): Promise<void> {
    if (R.child) return Promise.resolve();
    return (R.starting ??= boot().finally(() => (R.starting = undefined)));
  }

  async function boot() {
    try {
      await (R.installing ??= install().finally(() => (R.installing = undefined)));
      R.state = "starting";
      R.detail = "next dev --turbopack";
      clearStale(app);
      for (let i = 0; i < 25 && portBusy(); i++) await new Promise((r) => setTimeout(r, 200));
      R.child = spawn(join(app, "node_modules/.bin/next"), ["dev", "--turbopack", "-H", "127.0.0.1", "-p", String(RUNNER_PORT)], {
        cwd: app,
        env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", PORT: String(RUNNER_PORT) },
        detached: true, // its own process group, so stop() reaches next dev's forked server
      });
      R.child.stdout?.on("data", (d) => note(String(d)));
      R.child.stderr?.on("data", (d) => note(String(d)));
      R.child.on("exit", (code) => {
        note(`next dev exited ${code}`);
        R.child = undefined;
        if (R.state !== "installing") (R.state = "error"), (R.detail = `next dev exited ${code}`);
      });
      // "Ready" is printed before the port is bound: ready means it answers.
      const me = R.child;
      for (let i = 0; i < 150 && R.child === me; i++) {
        const ok = await fetch(`http://127.0.0.1:${RUNNER_PORT}${BASE}`, { redirect: "manual" }).then(() => true, () => false);
        if (ok && R.child === me) {
          R.state = "ready";
          R.detail = "";
          break;
        }
        await new Promise((r) => setTimeout(r, 200));
      }
    } catch (e) {
      R.state = "error";
      R.detail = String((e as Error).message);
    }
  }

  /** Deletes app files the tab no longer has (a full sync after the agent ran `rm`). */
  function prune(keep: Set<string>) {
    const KEEP_ALWAYS = new Set([...OWNED, "package.json", "next-env.d.ts"]);
    const walk = (dir: string) => {
      for (const e of readdirSync(join(app, dir), { withFileTypes: true })) {
        const rel = dir ? `${dir}/${e.name}` : e.name;
        if (e.name === "node_modules" || e.name === ".next" || e.name.startsWith(".")) continue;
        if (e.isDirectory()) walk(rel);
        else if (!keep.has(rel) && !KEEP_ALWAYS.has(rel)) {
          rmSync(join(app, rel));
          note(`removed ${rel} (gone from the tab)`);
        }
      }
    };
    if (existsSync(app)) walk("");
  }

  function writeFiles(files: Record<string, string>) {
    let depsChanged = false;
    for (const [rel, content] of Object.entries(files)) {
      const clean = normalize(rel).replace(/^(\.\.(\/|$))+/, "");
      if (clean.startsWith("/") || clean.split("/").includes("..") || clean.startsWith("node_modules")) continue;
      if (OWNED.has(clean)) continue;
      if (clean === "package.json") {
        // Keep the agent's dependencies; the runner keeps its own script and versions.
        const theirs = JSON.parse(content);
        const path = join(app, "package.json");
        const ours = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
        const deps = { ...(theirs.dependencies ?? {}), ...DEPS };
        delete deps["@next/swc-wasm-nodejs"];
        // Only a real dependency change restarts next dev.
        if (JSON.stringify(deps) === JSON.stringify(ours.dependencies)) continue;
        ours.dependencies = deps;
        writeFileSync(path, JSON.stringify(ours, null, 2));
        depsChanged = true;
        continue;
      }
      const full = join(app, clean);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content);
    }
    if (depsChanged && R.child) {
      // New dependencies: install them, then restart next dev.
      const old = R.child;
      R.child = undefined;
      old.removeAllListeners("exit");
      stop(old);
    }
    void start();
  }

  const json = (res: import("node:http").ServerResponse, body: unknown, status = 200) => {
    res.statusCode = status;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(body));
  };
  const readBody = (req: import("node:http").IncomingMessage) =>
    new Promise<string>((ok) => {
      let s = "";
      req.on("data", (d) => (s += d));
      req.on("end", () => ok(s));
    });

  return {
    name: "turbo-runner",
    configureServer(server) {
      void start();
      if (!(globalThis as any).__turboRunnerExitHook) {
        (globalThis as any).__turboRunnerExitHook = true;
        for (const sig of ["exit", "SIGINT", "SIGTERM"] as const) process.once(sig, () => { stop(R.child); if (sig !== "exit") process.exit(); });
      }
      server.middlewares.use("/__runner", async (req, res) => {
        const url = new URL(req.url ?? "/", "http://x");
        try {
          if (url.pathname === "/files" && req.method === "POST") {
            const { files, prune: full } = JSON.parse(await readBody(req));
            writeFiles(files ?? {});
            if (full) prune(new Set(Object.keys(files ?? {})));
            return json(res, { ok: true, state: R.state });
          }
          if (url.pathname === "/status") return json(res, { state: R.state, detail: R.detail, log: log.slice(-30) });
          if (url.pathname === "/check") {
            const path = url.searchParams.get("path") || "/";
            const mark = log.length;
            const t0 = Date.now();
            const r = await fetch(`http://127.0.0.1:${RUNNER_PORT}${BASE}${path === "/" ? "" : path}`, { redirect: "manual" }).catch((e) => e as Error);
            const status = r instanceof Error ? 0 : r.status;
            const html = r instanceof Error ? String(r.message) : await r.text();
            await new Promise((ok) => setTimeout(ok, 300)); // let the compile's log lines land
            const fresh = log.slice(Math.max(0, mark - 5));
            // Each error line, with the code frame and stack lines that follow it.
            const errors: string[] = [];
            for (let i = 0; i < fresh.length; i++) {
              if (!/error|⨯|failed|cannot|unexpected|not defined|module not found/i.test(fresh[i]) || /^ (GET|POST) /.test(fresh[i])) continue;
              const block = [fresh[i]];
              while (block.length < 10 && i + 1 < fresh.length && /^(\s|>|\||\d)/.test(fresh[i + 1])) block.push(fresh[++i]);
              const text = block.join("\n");
              if (!errors.includes(text)) errors.push(text);
            }
            return json(res, { status, ms: Date.now() - t0, errors, log: fresh.slice(-25), htmlBytes: html.length });
          }
          json(res, { error: "unknown runner route" }, 404);
        } catch (e) {
          json(res, { error: String((e as Error).message) }, 500);
        }
      });
    },
  };
}
