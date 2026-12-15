// Settings → Skills end to end in real Chrome with a fresh profile: the list, turning
// frontend-design off (gone from the agent's index, refused by read_file), adding one from
// GitHub and one by hand, both surviving a reload and a disk without them, then one cheap
// agent turn (Haiku through Aperture) that reads the hand-made one.
// URL=http://localhost:5197/ node scripts/ui-skills.mjs [--headed]   (a dev server with APERTURE_URL)
import { chromium } from "playwright-core";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

const root = new URL("..", import.meta.url).pathname;
const out = `${root}.ui-shots`;
mkdirSync(out, { recursive: true });
const profile = mkdtempSync(`${tmpdir()}/v0id-skills-`);
const BASE = (process.env.URL ?? "http://localhost:5173/app").replace(/\/?$/, "/");
const GH = process.env.SKILL_URL ?? "https://github.com/vercel-labs/agent-skills/tree/main/skills/composition-patterns";
const MODEL = process.env.MODEL ?? "anthropic/claude-haiku-5.5";

const ctx = await chromium.launchPersistentContext(profile, { channel: "chrome", headless: !process.argv.includes("--headed"), viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const page = ctx.pages()[0] ?? (await ctx.newPage());
page.on("pageerror", (e) => console.log("  pageerror:", e.message));
const ok = (cond, what) => { console.log(`${cond ? "ok  " : "FAIL"} ${what}`); if (!cond) process.exitCode = 1; };
const ready = () => page.waitForFunction(() => window.factory?.state?.phase === "ready" && window.factory.state.projectId, null, { timeout: 600_000 });
const cat = () => page.evaluate(async () => {
  const m = await import("/src/skillsCatalog.ts");
  await m.skillsReady();
  return { prompt: await m.guidesPrompt(), skills: m.listSkills().map((s) => ({ id: s.id, on: s.enabled })) };
});
const openSkills = async () => {
  await page.getByRole("button", { name: "Settings" }).click();
  if ((page.viewportSize()?.width ?? 1440) < 640) await page.getByLabel("Settings section").selectOption("skills");
  else await page.getByRole("tab", { name: "Skills" }).click();
  await page.getByRole("heading", { name: "Skills" }).waitFor();
  await page.waitForTimeout(300);
};
const shot = (name) => page.screenshot({ path: `${out}/skills-${name}.png` });

await page.goto(`${BASE}?intro=0`);
await page.evaluate(({ origin, model }) => {
  localStorage.setItem("factory.theme", "light");
  localStorage.setItem("factory.agentView", "chat");
  localStorage.setItem("factory.modelSettings.v1", JSON.stringify({ preset: "aperture", baseUrl: `${origin}/aperture/v1`, apiKey: "", headers: [], model }));
}, { origin: new URL(BASE).origin, model: MODEL });
await page.reload();
await ready();
console.log("booted");

// 1. The list.
await openSkills();
await shot("list-1440-light");
const before = await cat();
ok(before.skills.filter((s) => !s.id.startsWith("user/")).length >= 6, `lists the built-in guides (${before.skills.map((s) => s.id).join(", ")})`);
ok(before.prompt.includes("frontend-design/SKILL.md"), "the index has frontend-design while it's on");

// 2. Off: gone from the index, refused by read_file.
await page.locator('[data-skill="frontend-design"] [role="switch"]').click();
await page.waitForTimeout(300);
const off = await cat();
ok(!off.prompt.includes("frontend-design"), "the index no longer has frontend-design");
const refused = await page.evaluate(async () => {
  const m = await import("/src/skills.ts");
  try { await m.readSkillFile("~/.factory/skills/frontend-design/SKILL.md"); return "read it"; } catch (e) { return e.message; }
});
ok(/turned off/.test(refused), `read_file refuses it: "${refused}"`);
const stillReads = await page.evaluate(async () => (await (await import("/src/skills.ts")).readSkillFile("~/.factory/skills/design/SKILL.md")).slice(0, 20));
ok(stillReads.startsWith("---"), "read_file still reads a guide that's on");
console.log("index now:\n" + off.prompt);

// 3. From GitHub.
await page.getByRole("button", { name: "Add skill" }).click();
await page.getByRole("menuitem", { name: "From GitHub" }).click();
await page.getByLabel("Link").fill(GH);
await page.getByRole("button", { name: "Fetch" }).click();
await page.getByRole("heading", { name: /^Add .+\?$/ }).waitFor({ timeout: 60_000 });
await shot("github-preview-1440-light");
const ghName = (await page.getByRole("heading", { name: /^Add .+\?$/ }).textContent()).replace(/^Add |\?$/g, "");
await page.getByRole("button", { name: "Add skill" }).click();
await page.locator(`[data-skill="user/${ghName}"]`).waitFor();
ok(true, `added ${ghName} from GitHub`);

// 4. By hand.
await page.getByRole("button", { name: "Add skill" }).click();
await page.getByRole("menuitem", { name: "Write a new one" }).click();
await page.getByLabel("Name").fill("project-codename");
await page.getByLabel("Description").fill("This project's codename and where to use it. Read it when asked about the codename.");
await page.getByLabel("Instructions").fill("# Codename\n\nThe project's codename is BLUEHERON. When someone asks for the codename, answer with it in capitals.");
await shot("new-1440-light");
await page.getByRole("button", { name: "Add skill" }).click();
await page.locator('[data-skill="user/project-codename"]').waitFor();
await shot("added-1440-light");
const guest = await page.evaluate(() => window.factory.exec("ls ~/.factory/skills/user && ls -R ~/.factory/skills/user | head -20"));
ok(guest.output.includes("project-codename") && guest.output.includes(ghName), "both are on the guest disk");

// 5. Read one.
await page.locator(`[data-skill="user/${ghName}"]`).getByRole("button", { name: `Read ${ghName}` }).click();
await page.locator(".monaco-editor").waitFor({ timeout: 30_000 });
await page.waitForTimeout(1200);
await shot("read-1440-light");
await page.getByRole("button", { name: "Back to skills" }).click();

// 6. Reload: still there, frontend-design still off.
await page.reload();
await ready();
const after = await cat();
ok(after.skills.some((s) => s.id === "user/project-codename") && after.skills.some((s) => s.id === `user/${ghName}`), "added skills survive a reload");
ok(after.skills.find((s) => s.id === "frontend-design")?.on === false, "frontend-design is still off after a reload");

// 7. A disk without them gets them back.
await page.evaluate(() => window.factory.exec("rm -rf ~/.factory/skills/user"));
await page.evaluate(async () => (await import("/src/skillsCatalog.ts")).syncUserSkills());
const back = await page.evaluate(() => window.factory.exec("cat ~/.factory/skills/user/project-codename/SKILL.md"));
ok(back.output.includes("BLUEHERON"), "a disk without them gets them back from IndexedDB");

// 8. Looks: 1440 dark, 400 light and dark.
await openSkills();
await page.evaluate(() => localStorage.setItem("factory.theme", "dark"));
await page.reload();
await ready();
await openSkills();
await shot("list-1440-dark");
await page.keyboard.press("Escape");
await page.setViewportSize({ width: 400, height: 860 });
await page.waitForTimeout(500);
await openSkills();
await shot("list-400-dark");
await page.getByRole("button", { name: "Add skill" }).click();
await page.getByRole("menuitem", { name: "From GitHub" }).click();
await page.getByLabel("Link").fill("https://github.com/vercel-labs/agent-skills/tree/main/skills/writing-guidelines");
await page.getByRole("button", { name: "Fetch" }).click();
await page.getByRole("heading", { name: /^Add .+\?$/ }).waitFor({ timeout: 60_000 });
await shot("nolicence-400-dark");
ok(await page.getByRole("button", { name: "Add skill" }).isDisabled(), "no licence: Add waits for “Add it anyway”");
await page.getByRole("button", { name: "Cancel" }).click();
await page.keyboard.press("Escape");
await page.evaluate(() => localStorage.setItem("factory.theme", "light"));
await page.reload();
await ready();
await openSkills();
await shot("list-400-light");
await page.keyboard.press("Escape");
await page.setViewportSize({ width: 1440, height: 900 });

// 9. One Haiku turn that uses the hand-made skill. The request shows the index it was given.
const systems = [];
page.on("request", (r) => {
  if (r.method() !== "POST" || !/\/aperture\/v1\/(chat\/completions|messages)/.test(r.url())) return;
  try {
    const b = JSON.parse(r.postData() ?? "{}");
    const sys = b.system ? JSON.stringify(b.system) : JSON.stringify((b.messages ?? []).filter((m) => m.role === "system"));
    systems.push(sys);
  } catch {}
});
await page.getByPlaceholder("What should it build?").fill("What is this project's codename? Check your guides, then answer in one line. Don't change any files.");
await page.keyboard.press("Enter");
await page.waitForFunction(() => window.factory.state.busy, null, { timeout: 15_000 }).catch(() => {});
await page.waitForFunction(() => !window.factory.state.busy, null, { timeout: 240_000 });
const chat = await page.evaluate(() => window.factory.state.chat);
const reads = chat.filter((c) => c.kind === "tool" && c.name === "read_file").map((c) => c.input?.path ?? c.arg);
const answer = chat.filter((c) => c.kind === "agent").at(-1)?.text ?? "";
console.log("reads:", reads, "| answer:", answer.slice(0, 160), "|", chat.filter((c) => c.kind === "meta").map((c) => c.text).join(" / "));
ok(systems.length > 0 && systems[0].includes("project-codename") && !systems[0].includes("frontend-design"), `the turn's prompt lists project-codename and not frontend-design (${systems.length} requests)`);
ok(reads.some((p) => String(p).includes("user/project-codename")), "the agent read the added skill");
ok(/BLUEHERON/.test(answer), "it answered from the skill");
await shot("turn-1440-light");

await ctx.close();
rmSync(profile, { recursive: true, force: true });
