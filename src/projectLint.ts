// The lint rules a project gets when it has no oxlint config of its own: one per kind of project,
// run by the diagnostics tool (src/diagnostics.ts) with oxlint in Linux. A project's own
// .oxlintrc.json wins.
//
// Errors are what the agent's fix-it pass acts on, so only real bugs are errors: a hook called
// conditionally, a list without keys, `class` where React wants `className`, an image with no alt
// text. Likely mistakes are warnings, and style is off.
//
// The config sits outside the project (in Linux's shared tools folder), and oxlint reads override
// globs relative to the config, so these use no overrides. Build output is skipped on the
// command line instead, where paths are the project's.
//
// Pure data, no imports: scripts/diagnostics.test.mjs reads it without a VM.

export type LintFlavor = "next" | "react" | "expo" | "vue" | "svelte" | "astro" | "plain";

type Rules = Record<string, unknown>;
type Config = { plugins: string[]; categories: Record<string, string>; rules: Rules };

const BASE: Rules = {
  "eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none", ignoreRestSiblings: true }],
  "eslint/eqeqeq": ["warn", "always", { null: "ignore" }],
  "eslint/no-var": "error",
  "eslint/prefer-const": "warn",
  "eslint/no-control-regex": "off",
  "eslint/no-shadow": "off",
  "eslint/no-underscore-dangle": "off",
  "typescript/no-explicit-any": "off",
  "import/no-duplicates": "warn",
  "import/no-self-import": "error",
  // Path aliases and each framework's virtual modules ($lib, ~, #imports, astro:content) are the
  // bundler's to resolve; the build reports a missing import with its real cause.
  "import/default": "off",
  "import/named": "off",
  "import/namespace": "off",
  "import/no-unassigned-import": "off",
  "import/no-cycle": "off",
  // Their fixes are wrong often enough (a typed array's map stays typed) or they flag the fast path.
  "unicorn/no-useless-spread": "off",
  "unicorn/no-new-array": "off",
  "unicorn/no-array-fill-with-reference-type": "off",
  "unicorn/no-array-sort": "off",
  "unicorn/no-array-reverse": "off",
  "unicorn/consistent-function-scoping": "off",
  "unicorn/prefer-add-event-listener": "off",
  "unicorn/require-post-message-target-origin": "off",
};

const REACT: Rules = {
  "react/rules-of-hooks": "error",
  "react/exhaustive-deps": "warn",
  "react/jsx-key": "error",
  "react/jsx-no-duplicate-props": "error",
  "react/no-unknown-property": "error",
  "react/void-dom-elements-no-children": "error",
  "react/no-direct-mutation-state": "error",
  "react/no-children-prop": "warn",
  "react/static-components": "error",
  // React Compiler checks: worth knowing, not worth a fix-it pass in a project that doesn't use it.
  "react/purity": "warn",
  "react/immutability": "warn",
  "react/refs": "warn",
  "react/set-state-in-effect": "warn",
  "react/memo-dependencies": "warn",
  "react/hooks": "off",
  "react/exhaustive-effect-dependencies": "off",
  "react/incompatible-library": "off",
  "react/capitalized-calls": "off",
  "react/react-in-jsx-scope": "off",
  "react/no-array-index-key": "off",
};

// What a visitor with a screen reader or a keyboard runs into: errors when it's clear-cut.
const A11Y: Rules = {
  "jsx-a11y/alt-text": "error",
  "jsx-a11y/iframe-has-title": "error",
  "jsx-a11y/html-has-lang": "error",
  "jsx-a11y/aria-props": "error",
  "jsx-a11y/aria-role": "error",
  "jsx-a11y/role-has-required-aria-props": "error",
  "jsx-a11y/anchor-has-content": "warn",
  "jsx-a11y/anchor-is-valid": "warn",
  "jsx-a11y/heading-has-content": "warn",
  "jsx-a11y/label-has-associated-control": "warn",
  "jsx-a11y/click-events-have-key-events": "warn",
  "jsx-a11y/no-static-element-interactions": "warn",
  "jsx-a11y/no-noninteractive-element-interactions": "warn",
  "jsx-a11y/no-autofocus": "off",
  "jsx-a11y/prefer-tag-over-role": "off",
};

const config = (plugins: string[], ...rules: Rules[]): Config => ({
  plugins: ["typescript", "unicorn", "oxc", "import", ...plugins],
  categories: { correctness: "error", suspicious: "warn" },
  rules: Object.assign({}, BASE, ...rules),
});

export const LINT_CONFIGS: Record<LintFlavor, Config> = {
  // Local images may be a plain <img src={img.src}> (src/targets.ts says so), so no-img-element is off.
  next: config(["react", "jsx-a11y", "nextjs"], REACT, A11Y, { "nextjs/no-img-element": "off" }),
  react: config(["react", "jsx-a11y"], REACT, A11Y),
  // React Native renders no DOM: no DOM props or a11y-for-HTML rules.
  expo: config(["react"], REACT, { "react/no-unknown-property": "off", "react/void-dom-elements-no-children": "off" }),
  vue: config(["vue"]),
  svelte: config([]),
  astro: config([]),
  plain: config([]),
};

/** Folders a build or dev server writes: never the project's own code. */
export const LINT_IGNORE = [".next", ".svelte-kit", ".nuxt", ".output", ".astro", ".expo", ".react-router", ".vercel", "dist", "build", "out", "coverage"]
  .map((d) => `${d}/**`).concat("**/*.min.js");

/** A shell test on package.json, first match wins (Next and Astro projects also list react). */
const DETECT: [LintFlavor, string][] = [
  ["next", '"next"'],
  ["expo", '"expo"'],
  ["vue", '"nuxt"\\|"vue"'],
  ["svelte", '"svelte"\\|"@sveltejs/kit"'],
  ["astro", '"astro"'],
  ["react", '"react"'],
];

/**
 * The oxlint command, run in the project: its own config when it has one, else the flavor's,
 * written into `dir` (outside the project) first.
 */
export function lintCommand(oxlint: string, dir: string): string {
  const ignore = LINT_IGNORE.map((p) => `--ignore-pattern '${p}'`).join(" ");
  const detect = DETECT.map(([f, pat], i) => `${i ? "elif" : "if"} grep -q '${pat}' package.json 2>/dev/null; then F=${f}`).join("\n");
  const write = (Object.keys(LINT_CONFIGS) as LintFlavor[])
    .map((f) => `${f}) cat > "$C" <<'NOVEO_LINT'\n${JSON.stringify(LINT_CONFIGS[f])}\nNOVEO_LINT\n;;`).join("\n");
  return `if [ -f .oxlintrc.json ] || [ -f .oxlintrc.jsonc ] || [ -f oxlint.config.ts ]; then ${oxlint} --format unix ${ignore} . 2>/dev/null; exit $?; fi
F=plain
${detect}
fi
mkdir -p "${dir}"; C="${dir}/$F.json"
case "$F" in
${write}
esac
${oxlint} -c "$C" --format unix ${ignore} . 2>/dev/null`;
}
