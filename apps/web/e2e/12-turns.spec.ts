// Whole turns, with no tokens spent (the scripted model, e2e/mockModel.ts): the Chat's agent
// changes the app and the preview shows it, a turn can be taken back from its checkpoint, fx
// runs a turn on the same model source, and a model's error reaches the chat without breaking
// the next turn.
import { test, expect, preview, allowIssue } from "./fixtures";
import { chat, scripted, tool } from "./agent";

const ROUTE = "/e2e-turn";
const FILE = `app${ROUTE}/page.jsx`;
const pageWith = (text: string) => `export default function Page() {\n  return <main><h1>${text}</h1></main>;\n}\n`;

test.afterEach(async ({ app }) => {
  await app.evaluate(() => window.factory.newChat());
});

test("a chat turn writes a page the preview shows, and Restore to here takes the next turn back", async ({ app }) => {
  // Asked for before next dev has seen the new route, it 404s once or twice: the retry below.
  allowIssue(/404.*\/preview\/e2e-turn/);
  await app.evaluate(() => window.factory.newChat());
  try {
    const first = await scripted(app, [["write_file", { path: FILE, content: pageWith("Turn one") }]]);
    expect(first.reply).toContain(`wrote ${FILE}`);
    await expect(async () => {
      await tool(app, "navigate", { path: ROUTE });
      await expect(preview(app).locator("h1")).toHaveText("Turn one", { timeout: 5_000 });
    }).toPass({ timeout: 120_000 });

    await scripted(app, [["edit_file", { path: FILE, old_text: "Turn one", new_text: "Turn two" }]]);
    await expect(preview(app).locator("h1")).toHaveText("Turn two", { timeout: 60_000 });
    // Each turn that changed files is a checkpoint.
    await expect.poll(async () => (await chat(app)).filter((i) => i.kind === "meta" && i.checkpoint).length).toBe(2);

    // Back to how the first turn left it: the newest turn has no button, the first one does.
    await app.getByRole("button", { name: "Restore to here" }).first().click();
    await expect.poll(() => app.evaluate((f) => window.factory.readFile(f), FILE), { timeout: 30_000 }).toContain("Turn one");
    await expect(preview(app).locator("h1")).toHaveText("Turn one", { timeout: 60_000 });
  } finally {
    await tool(app, "navigate", { path: "/" }).catch(() => {});
    await app.evaluate((d) => window.factory.exec(`rm -rf ${d}`), `app${ROUTE}`);
  }
});

test("the page stays on screen while a turn breaks it and mends it", async ({ app }) => {
  allowIssue(/e2e-turn|Unexpected|Expected|Syntax|Parsing|Build|500/);
  // next dev logs the broken page too.
  for (const description of ["e2e-turn", "Expected '</'"]) test.info().annotations.push({ type: "next-error", description });
  await app.evaluate(() => window.factory.newChat());
  const heading = preview(app).locator("h1");
  try {
    await scripted(app, [["write_file", { path: FILE, content: pageWith("Before") }]]);
    await expect(async () => {
      await tool(app, "navigate", { path: ROUTE });
      await expect(heading).toHaveText("Before", { timeout: 5_000 });
    }).toPass({ timeout: 120_000 });
    // The scene that covers the page says "Building": note every time it's on screen from here.
    await app.evaluate(() => {
      const w = window as unknown as { covered: number; broke: boolean; watch: ReturnType<typeof setInterval> };
      w.covered = 0; w.broke = false;
      w.watch = setInterval(() => {
        if (!window.factory.state.busy) return;
        if ([...document.querySelectorAll('#preview-pane [role="status"]')].some((e) => e.textContent === "Building")) w.covered++;
        const doc = document.querySelector<HTMLIFrameElement>("#preview")?.contentDocument;
        if ((window.factory.state as unknown as { buildError: unknown }).buildError || doc?.querySelector("nextjs-portal")?.shadowRoot?.querySelector("[role=dialog], [data-nextjs-dialog]")) w.broke = true;
      }, 50);
    });
    await scripted(app, [
      ["write_file", { path: FILE, content: "export default function Page() {\n  return <main><h1>Half" }],
      ["check_preview", {}],
      ["write_file", { path: FILE, content: pageWith("After") }],
    ]);
    await expect(heading).toHaveText("After", { timeout: 60_000 });
    const seen = await app.evaluate(() => {
      const w = window as unknown as { covered: number; broke: boolean; watch: ReturnType<typeof setInterval> };
      clearInterval(w.watch);
      return { covered: w.covered, broke: w.broke };
    });
    expect(seen).toEqual({ covered: 0, broke: true });
  } finally {
    await tool(app, "navigate", { path: "/" }).catch(() => {});
    await app.evaluate((d) => window.factory.exec(`rm -rf ${d}`), `app${ROUTE}`);
  }
});

test("a model's error shows in the chat, and the next turn still runs", async ({ app }) => {
  allowIssue(/The model said no|400/);
  await app.evaluate((t) => { void window.factory.send(t); }, "Run the e2e script.\n[e2e] fail 400 The model said no");
  await expect.poll(async () => (await chat(app)).find((i) => i.kind === "meta" && i.tone === "error")?.text ?? "", { timeout: 60_000 }).toContain("The model said no");
  await app.waitForFunction(() => !window.factory.state.busy, null, { timeout: 30_000 });
  const { reply } = await scripted(app, [["search_code", { glob: "package.json" }]]);
  expect(reply).toContain("package.json");
});

test("an fx turn puts the agent cursor away when it completes", async ({ app }) => {
  await app.evaluate(async () => {
    const pilotUrl = "/src/pilot.ts";
    const syncUrl = "/src/ui/factory/terminalSync.ts";
    const { allowPilot, say } = await import(/* @vite-ignore */ pilotUrl) as { allowPilot(on: boolean): void; say(text: string): void };
    const { fromTerminal } = await import(/* @vite-ignore */ syncUrl) as { fromTerminal(project: string, bytes: Uint8Array): Promise<void> };
    allowPilot(true); // this project's starter is blank, so its preview would otherwise disallow the cursor
    say("looking");
    const bytes = new TextEncoder().encode(JSON.stringify({ history: [{
      user: { text: "Check the preview" }, assistant: "Done",
      execution: { turn_summary: { completed_at_ms: Date.now() } },
    }] }));
    await fromTerminal(window.factory.state.projectId ?? "default", bytes);
  });
  const cursor = app.locator(".pilot");
  await expect(cursor).toBeVisible();
  await expect(cursor).toBeHidden({ timeout: 10_000 });
  await app.evaluate(async () => {
    const url = "/src/pilot.ts";
    ((await import(/* @vite-ignore */ url)) as { allowPilot(on: boolean): void }).allowPilot(false);
  });
});

test("fx runs a turn on the same model, and its shell reaches the page's commands", async ({ app }) => {
  const left = app.locator('[data-pane="left"]');
  const was = await left.getByRole("tab", { selected: true }).textContent();
  await left.getByRole("tab", { name: "fx" }).click();
  try {
    const term = left.locator(".xterm-screen:visible").first();
    await expect(term).toBeVisible();
    // Its text is on a canvas (WebGL), so what shows is what fx did: its shell tool ran `todos` in
    // the page (fxCommands.ts), and the checklist is above its terminal. fx may not be up for the first try.
    await expect(async () => {
      await term.click();
      await app.keyboard.press("Control+u");
      // The whole prompt is the script's one line.
      await app.keyboard.type(`[e2e] call @shell {"command":"todos done=\\"Open fx\\" active=\\"Run a turn\\""}`);
      await app.keyboard.press("Enter");
      await expect(left.getByRole("button", { name: /1 of 2 done/ })).toBeVisible({ timeout: 20_000 });
    }).toPass({ timeout: 120_000 });
  } finally {
    await app.evaluate(async () => {
      const url = "/src/ui/fxCommands.ts";
      await ((await import(/* @vite-ignore */ url)) as { runPageCommand(c: string): Promise<unknown> }).runPageCommand("todos clear");
    });
    if (was && was.trim() !== "fx") await left.getByRole("tab", { name: was.trim() }).click();
  }
});
