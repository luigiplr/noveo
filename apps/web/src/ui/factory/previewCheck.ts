// What the agent learns from the preview: check_preview, v0id-browser's navigate, and the
// diagnostics tool's checks on a freshly loaded page.
import type { DiagnosticsResult } from "@/diagnostics";
import { exec, fetchApp, nextLog } from "@/linux";
import * as linux from "@/linux";
import { currentBuild, currentRoute, frameDocument, isBlank, runtimeErrorsSeen, show } from "./preview";
import { getState, set, sleep } from "./store";

/** Error lines from next dev's log, each with the code frame or stack after it. */
function errorBlocks(lines: string[]): string[] {
  const errors: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const head = lines[i]!;
    if (!/error|⨯|failed|cannot|unexpected|not defined|module not found/i.test(head) || /^ (GET|POST) /.test(head)) continue;
    const block = [head];
    while (block.length < 10 && i + 1 < lines.length && /^(\s|>|\||\d)/.test(lines[i + 1]!)) block.push(lines[++i]!);
    const text = block.join("\n");
    if (!errors.includes(text)) errors.push(text);
  }
  return errors;
}

/** What check_preview tells the agent. */
export async function check(path?: string): Promise<string> {
  // A WordPress site runs on its own origin, in its own pane (src/wp/check.ts).
  if (linux.devKind() === "wordpress") return (await import("@/wp/check")).checkSite(path);
  if (getState().viewing !== null) set({ viewing: null });
  const route = path ? (path.startsWith("/") ? path : "/" + path) : currentRoute();
  // The in-tab build is only a root Next.js app's: another stack shows nothing until its dev
  // server is up, and the last in-tab build may be another project's. Wait for the server.
  if (getState().lane !== "turbo" && (linux.devKind() !== "next" || linux.devWorkdir())) {
    for (let waited = 0; getState().lane !== "turbo" && waited < 60_000; waited += 500) await sleep(500);
    if (getState().lane !== "turbo") return "The dev server is still starting. Check again in a minute.";
  }
  if (getState().lane === "turbo") {
    const before = (await nextLog()).split("\n").length;
    const t0 = performance.now();
    let status = 0;
    try {
      // "/preview/" for the root: Vite serves only that, and Next redirects it to "/preview".
      const r = await fetchApp("/preview" + (route === "/" ? "/" : route));
      status = r.status;
      await r.arrayBuffer();
    } catch {}
    const ms = Math.round(performance.now() - t0);
    await show(route); // loads only for another route: the open page hot-reloads
    await sleep(1500); // HMR, hydration, effects, and the dev overlay
    const errors = errorBlocks((await nextLog()).split("\n").slice(Math.max(0, before - 3)));
    let text = "", overlay = "";
    try {
      const doc = frameDocument();
      text = doc?.body?.innerText ?? "";
      const root = (doc?.querySelector("nextjs-portal") as HTMLElement | null)?.shadowRoot;
      // innerText of its elements, not textContent: the shadow root carries its stylesheet.
      overlay = root ? [...root.children].filter((c) => c.tagName !== "STYLE").map((c) => (c as HTMLElement).innerText ?? "").join("\n").trim() : "";
      // Next's badge shares the portal and carries a big block of CSS. It isn't an error overlay.
      if (!/^(?:Unhandled Runtime Error|Runtime Error|Build Error|Failed to compile|Module not found|Error|TypeError|ReferenceError|SyntaxError)/m.test(overlay)) overlay = "";
    } catch {}
    // An error page, or a page that renders nothing while next dev logs errors: show them.
    set({ buildError: errors.length && (status >= 500 || isBlank()) ? errors.slice(-3).join("\n\n") : null });
    const parts = [`${linux.devKind() === "next" ? "next dev --turbopack" : "The dev server"} answered ${status} for ${route} in ${ms} ms.`];
    if (errors.length) parts.push(`SERVER/BUILD ERRORS\n${errors.slice(-12).join("\n")}`);
    if (overlay) parts.push(`DEV OVERLAY\n${overlay.slice(0, 2000)}`);
    const runtimeErrors = runtimeErrorsSeen();
    parts.push(runtimeErrors.length ? `RUNTIME ERRORS\n${[...new Set(runtimeErrors)].slice(0, 8).join("\n")}` : "No runtime errors in the browser.");
    parts.push(`Rendered text:\n${text.slice(0, 3000) || "(empty page)"}`);
    return parts.join("\n\n");
  }
  await show(route);
  await sleep(800);
  const build = currentBuild();
  if (!build) return "not built yet";
  if (!build.ok) return `BUILD FAILED\n${build.errors}`;
  let text = "";
  try { text = frameDocument()?.body?.innerText ?? ""; } catch {}
  const runtimeErrors = runtimeErrorsSeen();
  const errors = runtimeErrors.length ? `RUNTIME ERRORS\n${[...new Set(runtimeErrors)].slice(0, 8).join("\n")}` : "No runtime errors.";
  return `Built in the tab in ${build.ms} ms (instant preview; Turbopack is still starting).\n\n${errors}\n\nRendered text (${route}):\n${text.slice(0, 3000) || "(empty page)"}`;
}

/**
 * The diagnostics tool's checks (src/diagnostics.ts), on a freshly loaded preview. `before` holds
 * the reload until it settles: Check everything's audit, which reads the page as it is.
 */
export async function diagnose(opts: { before?: Promise<unknown> } = {}): Promise<DiagnosticsResult> {
  const { runDiagnostics } = await import("@/diagnostics");
  return runDiagnostics({
    exec: (c, ms) => exec(c, ms),
    typecheck: async () => (await import("@/typecheck")).typecheckInPage(),
    nextLog: async () => (getState().turboReady ? nextLog() : null),
    buildErrors: () => { const build = currentBuild(); return getState().lane === "instant" && build && !build.ok ? build.errors : null; },
    runtimeErrors: async () => {
      await opts.before?.catch(() => {});
      if (getState().viewing !== null) set({ viewing: null });
      await show(undefined, true);
      await sleep(1500); // hydration and effects
      return runtimeErrorsSeen().slice();
    },
  });
}

/** Opens a route in the panel and returns its text: v0id-browser's navigate. */
export async function navigate(path: string): Promise<string> {
  if (linux.devKind() === "wordpress") return (await import("@/wp/check")).openPage(path);
  if (getState().viewing !== null) set({ viewing: null });
  await show(path || "/", true);
  // The page as it paints, not as it starts loading (src/pilotPage.ts settle).
  await sleep(150);
  await import("@/pilotPage").then((m) => m.settle()).catch(() => {});
  let t = "";
  try { t = frameDocument()?.body?.innerText ?? ""; } catch {}
  return `Opened ${path || "/"}. Page text:\n${t.slice(0, 800)}`;
}
