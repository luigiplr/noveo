// Lab: Next.js 16 + Turbopack inside unkernel, in this tab, from the baked disk.
import { createKernel } from "unkernel/web";
const logEl = document.getElementById("log")!;
const t0 = performance.now();
const T = () => `${((performance.now() - t0) / 1000).toFixed(1)}s`;
const say = (s: string) => { logEl.textContent += `${T()} ${s}\n`; console.log("[unk]", s); };
const results: Record<string, number | string> = {};
(window as any).unkResults = results;
try {
  const vm = await createKernel({
    worker: true,
    cpus: Number(new URLSearchParams(location.search).get("cpus") ?? 4),
    memoryMiB: 3072,
    distro: { kind: "http", url: "/unk/alpine.erofs" },
    disks: [{ kind: "http", url: "/unk/data.img" }],
  } as any);
  results.boot = performance.now() - t0;
  say(`booted, cpus=${vm.stats?.().cpus ?? "?"}`);
  const sh = async (cmd: string, timeout = 600_000) => {
    const t = performance.now();
    const r = await vm.exec("sh", ["-lc", cmd], { timeout });
    say(`[${((performance.now() - t) / 1000).toFixed(1)}s exit ${r.exitCode}] $ ${cmd.slice(0, 70)}\n${(r.stdout + r.stderr).trim().split("\n").slice(-3).join("\n")}`);
    return r;
  };
  await sh("uname -m; node --version; ls ~/app; du -sh ~/app/.next 2>/dev/null");
  const td = performance.now();
  const dev = await vm.spawn("sh", ["-lc", "cd ~/app && NEXT_TELEMETRY_DISABLED=1 exec node_modules/.bin/next dev --turbopack -p 3000 2>&1"], { pty: false });
  const dec = new TextDecoder();
  dev.stderr.cancel();
  dev.stdout.pipeTo(new WritableStream({ write: (b) => say(`[next] ${dec.decode(b).trim()}`) })).catch(() => {});
  for (let i = 0; i < 900; i++) {
    try {
      const r = await vm.fetch("http://localhost:3000/");
      const html = await r.text();
      results.firstPage = performance.now() - td;
      say(`first page ${r.status} after ${(results.firstPage / 1000).toFixed(1)}s: ${html.match(/<h1[^>]*>([^<]*)/)?.[1]}`);
      break;
    } catch { await new Promise((r) => setTimeout(r, 500)); }
  }
  for (let i = 0; i < 3; i++) { const t = performance.now(); const r = await vm.fetch("http://localhost:3000/"); await r.text(); results[`warm${i}`] = performance.now() - t; say(`warm page in ${Math.round(performance.now() - t)} ms`); }
  await sh(`cd ~/app && sed -i 's/Describe an app on the left./EDITED in the tab/' app/page.jsx`);
  { const t = performance.now(); const r = await vm.fetch("http://localhost:3000/"); const h = await r.text(); results.afterEdit = performance.now() - t; say(`after edit ${r.status} in ${Math.round(results.afterEdit as number)} ms: ${h.match(/<h1[^>]*>([^<]*)/)?.[1]}`); }
  results.done = "ok";
} catch (e) {
  results.done = "error: " + (e as Error).message;
  say("ERROR " + ((e as Error).stack ?? e));
}
