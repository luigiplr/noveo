// The importers, the mapping onto a project's names, and the audit.   node --test test/units.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { importSystem, radiusScale, toOklch } from "../src/system.mjs";
import { applyToCss, applyToDesign, applyToLayout, fontsToInstall, mapToProject, projectTokens, tryOnCss } from "../src/project.mjs";
import { auditText, nearest } from "../src/audit.mjs";

const SHADCN = `
@layer base {
  :root {
    --background: oklch(1 0 0);
    --foreground: oklch(0.145 0 0);
    --primary: oklch(0.55 0.2 260);
    --primary-foreground: oklch(0.985 0 0);
    --border: #e5e5e5;
    --radius: 0.625rem;
    --font-sans: "Inter Tight", sans-serif;
  }
  .dark {
    --background: oklch(0.145 0 0);
    --foreground: oklch(0.985 0 0);
  }
}
@theme inline { --color-background: var(--background); --color-primary: var(--primary); }`;

test("a shadcn theme: colours, dark values, radius scale and fonts", () => {
  const s = importSystem(SHADCN, "Acme");
  assert.equal(s.name, "Acme");
  assert.deepEqual(Object.keys(s.colors).sort(), ["background", "border", "foreground", "primary", "primary-foreground"]);
  assert.match(s.colors.border, /^oklch\(0\.92/);
  assert.equal(s.dark.background, "oklch(0.145 0 0)");
  assert.deepEqual(s.radius, { sm: "0.375rem", md: "0.5rem", lg: "0.625rem", xl: "0.875rem" });
  assert.deepEqual(s.fonts, { sans: "Inter Tight" });
});

test("shadcn's older bare HSL channels and design tokens JSON", () => {
  assert.match(toOklch("222.2 84% 4.9%"), /^oklch\(0\.1/);
  const s = importSystem(JSON.stringify({
    color: { brand: { $type: "color", $value: "#e4572e" }, ink: { $type: "color", $value: "{color.base.900}" }, base: { 900: { $type: "color", $value: "#111" } } },
    font: { heading: { $type: "fontFamily", $value: ["Fraunces", "serif"] } },
    radius: { md: { $type: "dimension", $value: "8px" } },
  }));
  assert.ok(s.colors.brand && s.colors.ink && s.colors["base-900"]);
  assert.equal(s.colors.ink, s.colors["base-900"], "aliases are followed");
  assert.deepEqual(s.fonts, { display: "Fraunces" });
  assert.deepEqual(s.radius, { md: "8px" });
  assert.deepEqual(radiusScale("8px"), { sm: "4px", md: "6px", lg: "8px", xl: "12px" });
});

test("nothing to read says so", () => {
  assert.match(importSystem("body { color: red }").warnings[0], /No colours found/);
  assert.throws(() => importSystem("   "), /Paste/);
});

test("a system lands on the project's own names: primary on the starter's brand", () => {
  const project = projectTokens(`@theme { --color-brand: oklch(0.5 0.1 40); --color-ink: #111; --color-paper: #fff; --color-line: #eee; --font-sans: "Geist Variable"; }`);
  const m = mapToProject(importSystem(SHADCN, "Acme"), project);
  assert.equal(m.colors.brand, m.colors.primary);
  assert.equal(m.colors.paper, m.colors.background);
  assert.equal(m.colors.ink, m.colors.foreground);
  assert.equal(m.colors.line, m.colors.border);
  assert.equal(m.dark.paper, m.dark.background);
  const css = tryOnCss(m);
  assert.match(css, /--color-brand: oklch\(0\.55 0\.2 260\)/);
  assert.match(css, /--primary: oklch/);
  assert.match(css, /prefers-color-scheme: dark/);
});

test("applying writes one theme block, replaces it next time, and imports starter fonts", () => {
  const sys = importSystem(SHADCN, "Acme");
  const once = applyToCss('@import "tailwindcss";\n@theme { --color-brand: red; }\n', sys);
  const twice = applyToCss(once, { ...sys, name: "Other" });
  assert.equal(twice.match(/noveo-theme:start/g).length, 1);
  assert.match(twice, /\/\* Other \*\//);
  assert.match(once, /--font-sans: "Inter Tight Variable"/);
  const layout = applyToLayout('import "./globals.css";\nexport default function L() {}', sys, new Set(["@fontsource-variable/inter-tight"]));
  assert.match(layout, /import "@fontsource-variable\/inter-tight";/);
  assert.deepEqual(fontsToInstall({ fonts: { display: "Playfair Display" } }, new Set()), ["Playfair Display"]);
  assert.match(applyToDesign("# Design\n\n## Colour\n", sys, ["note"]), /## Theme: Acme[\s\S]*- note[\s\S]*## Colour/);
});

test("the audit finds what isn't on the system, with the nearest token", () => {
  const tokens = { brand: "oklch(0.55 0.2 260)", paper: "oklch(1 0 0)", ink: "oklch(0.145 0 0)" };
  const tsx = `import x from "#/thing";
export default function Card() {
  // #ffffff in a comment is fine
  return <div className="bg-blue-600 text-white p-[7px] rounded-lg" style={{ color: "#101010", fontFamily: "Arial" }}>
    <span className="bg-[#3b5bdb] text-ink">Hi</span>
  </div>;
}`;
  const f = auditText(tsx, "app/card.tsx", tokens);
  const found = f.map((x) => x.found);
  assert.ok(found.includes("bg-blue-600"));
  assert.ok(found.includes("text-white"));
  assert.ok(found.includes("p-[7px]"));
  assert.ok(found.includes("#101010"));
  assert.ok(found.includes("bg-[#3b5bdb]"));
  assert.ok(f.some((x) => x.kind === "font"));
  assert.ok(!found.includes("#ffffff"), "comments are skipped");
  assert.ok(!found.includes("text-ink"), "tokens are fine");
  assert.match(f.find((x) => x.found === "bg-blue-600").use, /brand/);
  assert.match(f.find((x) => x.found === "#101010").use, /ink/);
  assert.equal(nearest("#fff", tokens).name, "paper");
});

test("the audit leaves a stylesheet's own tokens and the theme block alone", () => {
  const css = `@theme { --color-brand: #e4572e; }\n:root { --x: rgb(0 0 0); }\n/* noveo-theme:start */\n@theme { --color-ink: #111; }\n/* noveo-theme:end */\n.btn { color: #e4572e; }`;
  const f = auditText(css, "app/globals.css", { brand: "#e4572e" });
  assert.deepEqual(f.map((x) => [x.line, x.found]), [[6, "#e4572e"]]);
  assert.deepEqual(auditText("bg-blue-500", "public/x.js", {}), [], "files outside the project's code aren't checked");
});
