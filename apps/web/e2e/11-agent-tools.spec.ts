// The agent's tools, with no tokens spent: the preview's tools called straight through
// v0id-browser (window.factory.mcp), and the agent's own tools through a chat turn the scripted
// model drives (e2e/mockModel.ts: "[e2e] call <tool> <json>" lines in the message). Also fx's
// `browser` command, a WordPress site seen from the host's side, the step checklist above the chat
// box, and the sign-in popup every OAuth flow shares. Command-line parsing, search's find/grep,
// install pins and the checklist's folding are unit tests (scripts/agent-tools.test.mjs).
import type { Page, TestInfo } from "@playwright/test";
import { test, expect, preview, allowIssue } from "./fixtures";
import { chat, scripted, tool } from "./agent";

/** A route of the app for a test, opened in the preview (next dev may need a moment to see it). */
async function page(app: Page, route: string, jsx: string) {
  await app.evaluate(([f, c]) => window.factory.writeFile(f, c), [`app${route}/page.jsx`, jsx] as const);
  await expect(async () => {
    const r = await tool(app, "navigate", { path: route });
    expect(r.text).toContain("e2e-ready");
  }).toPass({ timeout: 120_000 });
}
async function dropPage(app: Page, route: string) {
  await tool(app, "navigate", { path: "/" }).catch(() => {});
  await app.evaluate((d) => window.factory.exec(`rm -rf ${d}`), `app${route}`);
}

const TOOLS_PAGE = `"use client";
import { useState } from "react";
export default function Page() {
  const [n, setN] = useState(0);
  return (
    <main>
      <h1>e2e-ready</h1>
      <button onClick={() => { setN(n + 1); console.log("e2e clicked", n + 1); fetch("/preview/e2e-missing").catch(() => {}); }}>Add one</button>
      <p data-e2e="count">Count {n}</p>
      {n > 0 && <p>Loaded later</p>}
    </main>
  );
}
`;

test.describe("v0id-browser", () => {
  test("reads the page, clicks, and looks like DevTools", async ({ app }) => {
    // The button's request 404s on purpose, for network_requests.
    allowIssue(/e2e-missing/);
    // Asked for before next dev has seen the new route, it 404s once or twice: page() asks again.
    allowIssue(/404.*\/preview\/e2e-tools/);
    await page(app, "/e2e-tools", TOOLS_PAGE);
    try {
      const state = await tool(app, "get_window_state", { query: "Add one" });
      expect(state.image).toBe(true);
      const row = /\[(\d+)\] button "Add one"/.exec(state.text);
      expect(row, state.text).not.toBeNull();

      const clicked = await tool(app, "click", { element_index: Number(row![1]) });
      expect(clicked.isError, clicked.text).toBe(false);
      expect((await tool(app, "wait_for", { text: "Loaded later", timeout_ms: 10_000 })).text).toMatch(/is there/);
      await expect(preview(app).locator('[data-e2e="count"]')).toHaveText("Count 1");

      expect((await tool(app, "console_messages", { level: "log" })).text).toContain("e2e clicked 1");
      await expect.poll(async () => (await tool(app, "network_requests", { failed: true })).text).toContain("e2e-missing");
      expect((await tool(app, "evaluate", { expression: "document.querySelector('h1').textContent" })).text).toBe('"e2e-ready"');
      expect((await tool(app, "evaluate", { expression: "const a = 2; return a * 21" })).text).toBe("42");
      expect((await tool(app, "evaluate", { expression: "missingThing.x" })).text).toMatch(/^Threw: .*missingThing/);
      expect((await tool(app, "wait_for", { text: "never here", timeout_ms: 300 })).text).toMatch(/Timed out/);
      // A stale index is refused, not clicked somewhere else.
      await tool(app, "get_window_state", { include_screenshot: false });
      expect((await tool(app, "click", { element_token: "s00000000:0" })).text).toMatch(/stale_element_token|invalid_element_token/);
    } finally {
      await dropPage(app, "/e2e-tools");
    }
  });

  test("resizes the preview to a phone and back", async ({ app }) => {
    try {
      const phone = await tool(app, "set_viewport", { device: "phone" });
      const w = Number(/viewport (\d+)x/.exec(phone.text)?.[1]);
      expect(w, phone.text).toBeGreaterThan(300);
      expect(w).toBeLessThanOrEqual(390);
      const shot = await tool(app, "get_window_state", { include_screenshot: false });
      expect(shot.text).toMatch(new RegExp(`viewport ${w}x`));
    } finally {
      const back = await tool(app, "set_viewport", { device: "desktop" });
      expect(Number(/viewport (\d+)x/.exec(back.text)?.[1])).toBeGreaterThan(600);
    }
  });

  test("shows another site's look, and says why it can't", async ({ app }) => {
    // Its scripts don't run, and Chrome says so in the console.
    allowIssue(/Blocked script execution in 'about:/);
    // A site served by the test (with CORS, as a CDN would): laid out without its scripts.
    await app.context().route("https://e2e-site.test/**", (route) => {
      const url = route.request().url();
      const cors = { "access-control-allow-origin": "*" };
      if (url.endsWith(".css")) return route.fulfill({ headers: { ...cors, "content-type": "text/css" }, body: "body{background:#0b1020;color:#f5f5f5;font-family:Georgia,serif}h1{font-size:56px;font-weight:700}a.btn{background:#7c3aed;color:#fff;border-radius:999px;padding:12px 20px}" });
      return route.fulfill({
        headers: { ...cors, "content-type": "text/html" },
        body: `<!doctype html><html><head><title>E2E Site</title><link rel="stylesheet" href="/site.css"><script>document.title="ran"</script></head><body><h1>Ship faster</h1><p>${"A page with enough words to count as rendered. ".repeat(4)}</p><a class="btn" href="#">Start</a></body></html>`,
      });
    });
    // A Relay running on this computer would make the request itself, past the route above.
    const way = (to: "auto" | "extension") => app.evaluate(async (t) => {
      const url = "/src/ui/modelNetwork.ts";
      ((await import(/* @vite-ignore */ url)) as { setWayPreference(w: string): void }).setWayPreference(t);
    }, to);
    await way("extension");
    try {
      const r = await tool(app, "screenshot_site", { url: "https://e2e-site.test/", width: 1024 });
      expect(r.isError, r.text).toBe(false);
      expect(r.image).toBe(true);
      // Its title, not the one its script would set: nothing of the site runs.
      expect(r.text).toContain("“E2E Site”");
      expect(r.text).toContain("rgb(11, 16, 32)");
      expect(r.text).toContain("Georgia");
      expect(r.text).toMatch(/h1 56px/);
      expect(r.text).toMatch(/button: background rgb\(124, 58, 237\).*radius 999px/);
    } finally {
      await way("auto");
      await app.context().unroute("https://e2e-site.test/**");
    }
    // The app's own server isn't "another site".
    expect((await tool(app, "screenshot_site", { url: "http://localhost:3000/" })).text).toMatch(/private, loopback/);
  });
});

// A WordPress project's site runs on the WordPress host's origin (apps/wp-host): its dev server
// is started by the e2e config (playwright.config.ts webServer); against another E2E_URL without one, this skips.
test("sees a WordPress site, and says it can't click there", async ({ app }) => {
  const origin = await app.evaluate(async () => {
    const url = "/src/wp/protocol.ts";
    return ((await import(/* @vite-ignore */ url)) as { hostOrigin(): string }).hostOrigin();
  });
  const up = await fetch(origin).then((r) => r.ok, () => false);
  test.skip(!up, `the WordPress host isn't running at ${origin}`);
  // The editor's own noise: pictures from servers that don't allow it, WordPress's check that it can
  // call itself (refused, apps/wp-host/public/sw.js), and a page asked for while next dev restarts.
  allowIssue(/gravatar\.com|s\.w\.org|unload is not allowed|\/hello-world\/|502 \(\).*\/preview$|GET .*\/preview /);
  const back = await app.evaluate(() => window.factory.state.projectId);
  const id = await app.evaluate(async () => {
    const actions = "/src/wp/actions.ts";
    const m = (await import(/* @vite-ignore */ actions)) as { createWordPressProject(n: string, s: string): Promise<string>; siteReady(ms?: number): Promise<void> };
    const id = await m.createWordPressProject("E2E site", "empty");
    await m.siteReady(240_000);
    return id;
  });
  try {
    const state = await tool(app, "get_window_state", {});
    expect(state.isError, state.text).toBe(false);
    expect(state.image).toBe(true);
    expect(state.text).toContain("A WordPress site: look, don't act.");
    const click = await tool(app, "click", { element_index: 0 });
    expect(click.isError, click.text).toBe(true);
    expect(click.text).toMatch(/WordPress/);
    // The block editor's page stays readable: WordPress asks the browser to isolate it (apps/wp-host/public/sw.js).
    await app.evaluate(async () => {
      const host = "/src/wp/host.ts";
      const m = (await import(/* @vite-ignore */ host)) as { navigate(p: string): Promise<unknown> };
      await m.navigate("/wp-admin/post-new.php");
    });
    await expect.poll(async () => (await tool(app, "get_window_state", {})).text, { timeout: 60_000 }).toContain("/wp-admin/post-new.php");
    // Its canvas is a frame of its own, with the theme's styles (apps/wp-host/src/mu-plugin.ts).
    const canvas = () => app.frames().find((f) => f.url().includes("/noveo-frame#"));
    await expect.poll(() => canvas()?.evaluate(() => [...document.styleSheets].filter((x) => x.href).length) ?? 0, { timeout: 30_000 }).toBeGreaterThan(0);
  } finally {
    if (back) await app.evaluate((p) => window.factory.projects.open(p), back);
    await app.evaluate((p) => window.factory.projects.remove(p), id);
  }
});

test("fx's `browser` command answers in the page", async ({ app }) => {
  type Run = (c: string) => Promise<{ code: number; output: string }>;
  const run = (command: string) => app.evaluate(async (c) => {
    // The dev server serves the app's own modules: the same command fx's shell runs (fxHost.ts).
    const url = "/src/ui/fxBrowser.ts";
    const m = (await import(/* @vite-ignore */ url)) as { runBrowserCommand: Run };
    return m.runBrowserCommand(c);
  }, command);

  const help = await run("browser");
  expect(help.code).toBe(0);
  for (const name of ["get_window_state", "click", "evaluate", "set_viewport", "screenshot_site"]) expect(help.output).toContain(name);
  expect((await run("browser evaluate --help")).output).toContain("expression (required)");

  // The test before this one leaves a WordPress project: the preview may still be on its way back.
  await expect.poll(() => run(`browser evaluate expression='1 + 1'`), { timeout: 60_000 }).toEqual({ code: 0, output: "2" });
  expect(await run(`browser evaluate '{"expression":"[1,2].length"}'`)).toEqual({ code: 0, output: "2" });
  // A string argument stays text though it parses as a number: evaluate gets "42", not 42.
  expect(await run("browser evaluate expression=42")).toEqual({ code: 0, output: "42" });
  expect((await run("browser nope")).code).toBe(1);

  const shot = await run("browser get_window_state max_elements=3");
  const path = /Screenshot: (\/tmp\/browser\/shot-\d+\.png)/.exec(shot.output)?.[1];
  expect(path, shot.output).toBeTruthy();
  const file = await app.evaluate((p) => window.factory.exec(`head -c 8 ${p} | od -An -c | tr -d ' '`), path!);
  expect(file.output).toContain("PNG");
  await app.evaluate(() => window.factory.exec("rm -rf /tmp/browser"));
});

test("fx's `todos` and `integrate` commands answer in the page", async ({ app }) => {
  type Run = (c: string) => Promise<{ code: number; output: string }>;
  const run = (command: string) => app.evaluate(async (c) => {
    const url = "/src/ui/fxCommands.ts";
    const m = (await import(/* @vite-ignore */ url)) as { runPageCommand: Run };
    return m.runPageCommand(c);
  }, command);
  try {
    expect(await run(`todos done="Read the page" active="Make it white" pending="Check it"`)).toEqual({ code: 0, output: "1 of 3 done." });
    // The same checklist the chat agent's update_todos shows.
    await expect(app.getByRole("button", { name: /1 of 3 done/ })).toBeVisible();
    // A long list folds its finished steps into one row, which opens them again.
    expect((await run(`todos done=A done=B done=C active=D pending=E pending=F pending=G`)).output).toBe("3 of 7 done.");
    const steps = app.getByRole("list", { name: "The agent's steps" });
    await expect(steps.getByRole("listitem")).toHaveCount(5);
    await steps.getByRole("button", { name: "3 done" }).click();
    await expect(steps.getByRole("listitem")).toHaveText(["A", "B", "C", "D", "E", "F", "G"]);
    expect((await run("integrate nope")).output).toMatch(/no integration "nope"/);
    expect((await run("integrate")).output).toContain("resend (Resend)");
  } finally {
    await run("todos clear");
  }
  await expect(app.getByRole("button", { name: /of 3 done/ })).toBeHidden();
});

test.describe("the agent's own tools, through a scripted turn", () => {
  test.afterEach(async ({ app }) => {
    // The chat as it was: empty, no checklist.
    await app.evaluate(() => window.factory.newChat());
  });

  test("search_code finds code, and leaves secrets out", async ({ app }) => {
    const token = `e2eNeedle${Date.now()}`;
    await app.evaluate(([t]) => window.factory.writeFile("lib/e2e-search.ts", `export const needle = "${t}";\n`), [token] as const);
    try {
      const { reply, steps } = await scripted(app, [["search_code", { pattern: token }]]);
      expect(steps.map((s) => s.name)).toContain("search_code");
      expect(reply).toContain(`lib/e2e-search.ts:1:`);
      // A key file holding the same text stays out, with the guest's own find and grep (busybox).
      await app.evaluate(([t]) => window.factory.writeFile(".env.e2e-search.local", `E2E_KEY=${t}\n`), [token] as const);
      const secret = await scripted(app, [["search_code", { pattern: token }]]);
      expect(secret.reply).toContain("lib/e2e-search.ts");
      expect(secret.reply).not.toContain(".env");
    } finally {
      await app.evaluate(() => window.factory.exec("rm -f lib/e2e-search.ts .env.e2e-search.local; rmdir lib 2>/dev/null; true"));
    }
  });

  test("update_todos shows a checklist above the chat box", async ({ app }, info) => {
    const card = app.getByRole("button", { name: /of 3 done/ });
    const list = app.getByRole("list", { name: "The agent's steps" });
    const { reply, steps } = await scripted(app, [["update_todos", { todos: [
      { text: "Read the page", status: "done" },
      { text: "Make the background white", status: "active" },
      { text: "Check it in the preview", status: "pending" },
    ] }]]);
    expect(reply).toContain("1 of 3 done");
    expect(steps.map((s) => s.name)).toContain("update_todos");
    // Left unfinished at the turn's end: it stays, as where the agent got to.
    await expect(card).toHaveText(/1 of 3 done/);
    await expect(list.getByRole("listitem")).toHaveText(["Read the page", "Make the background white", "Check it in the preview"]);
    await expect(list.getByLabel("done")).toHaveCount(1);
    // The call itself isn't a step in the chat.
    await expect(app.getByText("update_todos", { exact: true })).toHaveCount(0);
    await shots(app, info, "todos");

    // Folded, it names the step it's on.
    await card.click();
    await expect(card).toHaveAttribute("aria-expanded", "false");
    await expect(card).toContainText("Make the background white");
    await card.click();

    // All done, the card goes once the turn ends.
    await scripted(app, [["update_todos", { todos: ["Read the page", "Make the background white", "Check it in the preview"].map((text) => ({ text, status: "done" })) }]]);
    await expect(card).toBeHidden();
  });

  test("a text message steers the active fx turn", async ({ app }) => {
    const script = 'Run the e2e script.\n[e2e] call run {"command":"sleep 3; printf steered"}';
    await app.evaluate((text) => { void window.factory.send(text); }, script);
    await expect.poll(async () => (await chat(app)).some((i) => i.kind === "tool" && i.state === "run")).toBe(true);
    const why = await app.evaluate(() => window.factory.steerTurn("Keep the change small."));
    expect(why).toBeNull();
    expect((await chat(app)).some((i) => i.kind === "user" && i.text === "Keep the change small.")).toBe(true);
    await app.waitForFunction(() => !window.factory.state.busy, null, { timeout: 30_000 });
    expect((await chat(app)).some((i) => i.kind === "agent" && i.text?.startsWith("e2e done"))).toBe(true);
  });

  test("repeated failures steer, then stop instead of looping", async ({ app }) => {
    const from = (await chat(app)).length;
    const script = `Run the e2e script.\n${Array.from({ length: 3 }, () => '[e2e] call read_file {"path":"missing-e2e"}').join("\n")}`;
    await app.evaluate((text) => { void window.factory.send(text); }, script);
    await app.waitForFunction(() => !window.factory.state.busy, null, { timeout: 60_000 });
    const items = (await chat(app)).slice(from);
    expect(items.filter((i) => i.kind === "tool" && i.name === "read_file")).toHaveLength(3);
    expect(items.some((i) => i.kind === "meta" && i.text?.includes("repeated tool calls made no progress"))).toBe(true);
  });

  test("background commands finish and keep their output", async ({ app }) => {
    const started = await scripted(app, [["run", { command: "sleep 2; printf 'background-e2e'", background: true }]]);
    const id = /bg-[a-z0-9-]+/i.exec(started.reply)?.[0];
    expect(id, started.reply).toBeTruthy();
    await app.waitForTimeout(3000);
    const done = await scripted(app, [["task_status", { id }]]);
    expect(done.reply).toContain("finished with exit 0");
    expect(done.reply).toContain("background-e2e");
    expect(done.reply).toContain(`/tmp/noveo/tasks/${id}/output.log`);
  });

  test("a background command can be stopped", async ({ app }) => {
    const started = await scripted(app, [["run", { command: "sleep 60", background: true }]]);
    const id = /bg-[a-z0-9-]+/i.exec(started.reply)?.[0];
    expect(id, started.reply).toBeTruthy();
    const stopped = await scripted(app, [["task_stop", { id }]]);
    expect(stopped.reply).toContain("finished with exit 143");
  });

  test("large command output is recoverable through paged read_file", async ({ app }) => {
    const result = await app.evaluate(() => window.factory.exec(`bun -e 'process.stdout.write("BEGIN" + "x".repeat(30000) + "END")'`));
    expect(result.output).toContain("BEGIN");
    expect(result.output).toContain("END");
    const path = /Full output: (\/tmp\/noveo\/output\/[^.]+\.log)/.exec(result.output)?.[1];
    expect(path, result.output).toBeTruthy();
    const read = await scripted(app, [["read_file", { path, offset: 29990, limit: 500 }]]);
    expect(read.reply).toContain("END");
    expect(read.reply).toContain("characters 29991–30008 of 30008");
  });

  test("Explore sub-agents get no write tools and only read-only run", async ({ app }) => {
    const result = await app.evaluate(async () => {
      const { exploreTools } = await import(/* @vite-ignore */ "/src/tools/explore.ts") as typeof import("@/tools/explore");
      const fake = (name: string) => ({ name, description: name, idempotent: true, inputSchema: { type: "object" }, execute: () => "ran" });
      const tools = exploreTools([fake("read_file"), fake("write_file"), fake("run"), fake("web_search")]);
      let refused = "";
      try { await tools.find((t) => t.name === "run")!.execute({ command: "rm -rf x" }, { signal: new AbortController().signal, executionId: "e", sessionId: "s" }); }
      catch (e) { refused = (e as Error).message; }
      return { names: tools.map((t) => t.name), refused };
    });
    expect(result.names).toEqual(["read_file", "run", "web_search"]);
    expect(result.refused).toContain("Explore is read-only");
  });

  test("add_integration asks for the key, installs, and says what to write", async ({ app }) => {
    test.setTimeout(420_000);
    // The install is real (bun from npm in the tab's Linux): without the registry, skip rather than fail.
    const npm = await app.evaluate(() => window.factory.exec(`bun -e "fetch('https://registry.npmjs.org/resend',{method:'HEAD'}).then((r)=>console.log(r.status),()=>console.log(0))"`));
    test.skip(npm.output.trim() !== "200", "npm's registry isn't reachable from Linux in the tab");
    const question = app.getByRole("region", { name: "The agent asks" });
    try {
      const { reply } = await scripted(app, [["add_integration", { name: "resend" }]], async () => {
        await expect(question).toBeVisible({ timeout: 60_000 });
        await expect(question).toContainText("Your Resend API key?");
        // No key given: nothing is stored, and the tool says so.
        await question.getByRole("button", { name: "Decide for me" }).click();
      }, 360_000);
      expect(reply).toContain("The user didn't give RESEND_API_KEY");
      expect(reply).toContain("Installed resend@6.41.0");
      expect(reply).toContain("Resend setup:");
      expect(await app.evaluate(() => window.factory.readFile("package.json"))).toContain('"resend"');
    } finally {
      await app.evaluate(() => window.factory.exec("bun remove resend >/dev/null 2>&1; true"));
    }
  });
});

test("every sign-in popup: its callback answers it, and coming back or aborting cancels it", async ({ app }) => {
  // src/ui/oauth/core.ts popupFlow, which every OAuth sign-in goes through (GitHub's included).
  try {
    const r = await app.evaluate(async () => {
      const url = "/src/ui/oauth/core.ts";
      type Flow = (go: (w: Window, state: string) => Promise<void>, o?: { signal?: AbortSignal }) => Promise<URLSearchParams>;
      const { popupFlow } = (await import(/* @vite-ignore */ url)) as { popupFlow: Flow };
      const outcome = (p: Promise<URLSearchParams>) => p.then((q) => `code ${q.get("code")}`, (e: Error) => e.name);
      // The callback page's reply, as /oauth/callback posts it; another sign-in's state is ignored.
      const answered = await outcome(popupFlow(async (_w, state) => {
        const ch = new BroadcastChannel("v0id-oauth");
        ch.postMessage({ state: "someone-else", code: "wrong" });
        ch.postMessage({ state, code: "right" });
        ch.close();
      }));
      // Closed or left behind: the tab getting focus back settles it (once the flow is up).
      let listening = () => {};
      const up = new Promise<void>((ok) => { listening = ok; });
      const left = outcome(new Promise((ok, no) => { popupFlow(async () => { listening(); }).then(ok, no); }));
      await up;
      window.dispatchEvent(new FocusEvent("focus"));
      const ac = new AbortController();
      const aborted = outcome(popupFlow(async () => {}, { signal: ac.signal }));
      ac.abort();
      return { answered, left: await left, aborted: await aborted };
    });
    expect(r).toEqual({ answered: "code right", left: "AbortError", aborted: "AbortError" });
  } finally {
    for (const p of app.context().pages()) if (p !== app && p.url() === "about:blank") await p.close();
  }
});

/** The chat side at 1440 and 400 px, light and dark, attached to the report. */
async function shots(app: Page, info: TestInfo, name: string) {
  const size = app.viewportSize()!;
  const pane = app.locator('[data-pane="left"]');
  try {
    for (const width of [1440, 400]) {
      await app.setViewportSize({ width, height: 900 });
      for (const dark of [false, true]) {
        await app.evaluate((d) => document.documentElement.classList.toggle("dark", d), dark);
        await app.waitForTimeout(150);
        // At 400 px the panes stack; the whole window shows where the card sits.
        const target = width > 480 && (await pane.count()) ? pane : app.locator("body");
        await info.attach(`${name}-${width}-${dark ? "dark" : "light"}`, { body: await target.screenshot(), contentType: "image/png" });
      }
    }
  } finally {
    await app.evaluate(() => document.documentElement.classList.toggle("dark", false));
    await app.setViewportSize(size);
  }
}
