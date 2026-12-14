// Each kind of project's target (src/targets.ts): every kind has one, every guide it names
// exists (Noveo's own in packages/guest/skills, published ones pinned in packages/guest/skills-lock.json), and its
// suggested connections are https.   node --test scripts/targets.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { TARGETS, targetOf } from "../src/targets.ts";
import { FRAMEWORKS } from "../src/frameworks.ts";

const GUIDES = new URL("../../../packages/guest/skills/", import.meta.url);
const guideIds = readdirSync(GUIDES, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
const pinned = Object.keys(JSON.parse(readFileSync(new URL("../../../packages/guest/skills-lock.json", import.meta.url), "utf8")).skills);
const known = (g) => existsSync(new URL(`${g}/SKILL.md`, GUIDES)) || pinned.includes(g);

test("every kind of project has a target", () => {
  for (const kind of ["next", "wordpress", ...Object.keys(FRAMEWORKS)]) assert.equal(targetOf(kind).kind, kind, kind);
  assert.equal(targetOf(undefined).kind, "next");
  assert.equal(targetOf("an-extension-kind").kind, "next");
});

for (const t of Object.values(TARGETS)) {
  test(`${t.kind}: guides exist and its own is listed`, () => {
    assert.ok(t.guides.includes(t.guide), `lists its own guide, ${t.guide}`);
    for (const g of t.guides) assert.ok(known(g), `${g} is in packages/guest/skills or packages/guest/skills-lock.json`);
    // Noveo's own guide is named for its folder (third-party ones keep their upstream names).
    const md = readFileSync(new URL(`${t.guide}/SKILL.md`, GUIDES), "utf8");
    assert.match(md, new RegExp(`^---\\nname: ${t.guide}\\n`), `${t.guide}/SKILL.md names itself ${t.guide}`);
    if (t.kind !== "next") assert.ok(!t.guides.includes("nextjs"), "no Next.js guide outside Next.js");
  });

  test(`${t.kind}: prompt lines and connections`, () => {
    assert.ok(t.intro.startsWith("You build"));
    if (t.kind !== "next") assert.match(t.env[0], /^Project: \/home\/user\/app/, "its first line names the project");
    assert.ok(!t.env.join("\n").includes("next dev"), "no next dev outside Next.js");
    assert.ok(t.images.use.length > 0);
    if (t.images.dir) assert.ok(!t.images.dir.startsWith("/") && !t.images.dir.includes(".."), "image folder inside the app");
    for (const c of t.connections) assert.match(c.url, /^https:\/\//);
  });
}

test("every guide folder is listed in packages/guest/skills/README.md", () => {
  const readme = readFileSync(new URL("README.md", GUIDES), "utf8");
  for (const g of guideIds) assert.ok(readme.includes(`\`${g}/\``), `${g} is in the README`);
});
