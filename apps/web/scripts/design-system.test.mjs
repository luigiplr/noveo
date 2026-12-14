// Keeps the app's UI on its design system (DESIGN.md): one type scale, color only from tokens,
// and the shared components in src/components/ui instead of hand-rolled copies. Each rule names
// what to use instead. The landing page (src/landing) is its own surface and is not checked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const src = join(root, "src");

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (name !== "landing" && name !== "node_modules") walk(p, out); }
    else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}

const RULES = [
  {
    name: "type scale",
    // 20px and up is a one-off display moment; below 10px only appears in drawn miniatures.
    test: (line) => [...line.matchAll(/text-\[(\d+(?:\.\d+)?)px\]/g)].some((m) => +m[1] >= 10 && +m[1] < 20),
    fix: "use text-2xs (11) · text-xs (12) · text-ui (13) · text-sm (14) · text-title (15) · text-heading (17)",
  },
  {
    name: "palette colors",
    test: (line) => /\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|decoration)-(?:red|green|blue|amber|yellow|emerald|sky|zinc|neutral|gray|slate|stone|orange|violet|purple|rose|pink|indigo|teal|cyan|lime|fuchsia)-\d{2,3}\b/.test(line),
    fix: "use a token: ok, warn, destructive, agent (and ok-text / warn-text for text)",
  },
  {
    name: "arbitrary colors",
    test: (line) => /\b[a-z:-]+-\[(?:oklch|rgb|hsl|#)/.test(line),
    fix: "add a token to src/style.css and use it by name",
    // The logo keeps its own blue.
    allow: ["components/factory/Mark.tsx"],
  },
  {
    name: "spinner",
    test: (line) => /<Loader2\b[^>]*animate-spin/.test(line),
    fix: "use <Spinner /> from @/components/ui/spinner",
    allow: ["components/ui/spinner.tsx"],
  },
  {
    name: "secret field",
    test: (line) => /<EyeOff\b/.test(line),
    fix: "use <SecretInput /> from @/components/ui/secret-input",
    allow: ["components/ui/secret-input.tsx"],
  },
  {
    name: "checkbox",
    test: (line) => /<input\b[^>]*type="checkbox"/.test(line),
    fix: "use <Checkbox /> from @/components/ui/checkbox",
  },
  {
    name: "select",
    test: (line) => /<select\b/.test(line),
    fix: "use <Select /> (or <NativeSelect /> where the phone's own picker is better)",
    allow: ["components/ui/native-select.tsx"],
  },
  {
    name: "skeleton",
    test: (line) => /\banimate-pulse\b[^"]*\bbg-(?:muted|accent)\b|className="shimmer\b/.test(line),
    fix: "use <Skeleton /> from @/components/ui/skeleton",
    allow: ["components/ui/skeleton.tsx"],
  },
  {
    name: "local copy of a shared component",
    test: (line) => /^function (?:Badge|Kbd|Spinner|Field|Skeleton|Segmented|Tile)\(/.test(line),
    fix: "import it from @/components/ui instead of redefining it",
    allowDir: "components/ui/",
  },
  {
    name: "cn import",
    test: (line) => /from "(?:cn|clsx|tailwind-merge)"/.test(line),
    fix: 'import { cn } from "@/ui/utils" (it carries the type scale); `shadcn add` writes from "cn", so repoint it',
  },
  {
    name: "dialog primitive",
    test: (line) => /Dialog as DialogPrimitive|from "vaul"/.test(line),
    fix: "use Dialog from @/components/ui/dialog (a bottom sheet on phones, stacked when nested)",
    // The welcome and the invite are full-screen pages, not dialogs or sheets.
    allow: ["components/ui/dialog.tsx", "components/factory/WelcomeDialog.tsx", "components/factory/collab/InviteWelcome.tsx"],
  },
  {
    name: "padless button",
    test: (line) => /<Button\b[^>]*className="[^"]*\bh-auto\b[^"]*\bp-0\b/.test(line),
    fix: 'use <Button size="inline"> (with variant="quiet" for muted text actions)',
  },
  {
    name: "segmented control",
    test: (line) => /rounded-(?:lg|md) (?:border )?bg-muted(?:\/40)? p-(?:1|0\.5)\b/.test(line),
    fix: "use <Segmented /> from @/components/ui/segmented",
    allow: ["components/ui/segmented.tsx"],
  },
];

// DESIGN.md has to keep up: every component file and every color token is named in it.
test("DESIGN.md covers every component and color token", () => {
  const doc = readFileSync(join(root, "DESIGN.md"), "utf8");
  const missing = [];
  for (const f of readdirSync(join(src, "components/ui"))) {
    const name = f.replace(/\.tsx$/, "");
    if (!doc.includes(`\`${name}\``) && !doc.includes(`${name}.tsx`)) missing.push(`component src/components/ui/${f}`);
  }
  const css = readFileSync(join(src, "style.css"), "utf8");
  for (const [, token] of css.matchAll(/--color-([a-z0-9-]+):/g)) {
    // A family is documented once by its prefix, e.g. `chart-*`.
    const family = token.split("-")[0];
    if (!doc.includes(`\`${token}\``) && !doc.includes(`\`${family}-*\``)) missing.push(`token ${token}`);
  }
  assert.deepEqual(missing, [], `\nAdd these to DESIGN.md:\n${missing.join("\n")}\n`);
});

test("UI code stays on the design system", () => {
  const problems = [];
  for (const file of walk(src)) {
    const rel = relative(src, file);
    const lines = readFileSync(file, "utf8").split("\n");
    for (const rule of RULES) {
      if (rule.allow?.includes(rel) || (rule.allowDir && rel.startsWith(rule.allowDir))) continue;
      lines.forEach((line, i) => { if (rule.test(line)) problems.push(`src/${rel}:${i + 1}  ${rule.name}: ${rule.fix}`); });
    }
  }
  assert.deepEqual(problems, [], `\n${problems.join("\n")}\n`);
});
