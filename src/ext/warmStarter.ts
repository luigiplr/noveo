// The packages the disk's Next.js starter has installed (scripts/bake-disk.mjs writes the same
// list into ~/app/package.json; scripts/ext-parts.test.mjs fails when the two differ). A
// project that needs nothing beyond them opens at once on the shared node_modules, with no
// install: that is what makes a template "instant".
import satisfies from "semver/functions/satisfies.js";
import validRange from "semver/ranges/valid.js";

export const WARM_STARTER: { dependencies: Record<string, string>; devDependencies: Record<string, string> } = {
  dependencies: {
    next: "16.4.6",
    react: "19.2.9",
    "react-dom": "19.2.9",
    "lucide-react": "1.83.0",
    "@fontsource-variable/bricolage-grotesque": "5.3.0",
    "@fontsource-variable/fraunces": "5.3.0",
    "@fontsource-variable/geist": "5.3.0",
    "@fontsource-variable/geist-mono": "5.3.0",
    "@fontsource-variable/instrument-sans": "5.3.0",
    "@fontsource-variable/inter-tight": "5.3.0",
    "@fontsource-variable/space-grotesk": "5.3.0",
    "@fontsource/instrument-serif": "5.3.0",
  },
  devDependencies: { tailwindcss: "4.3.5", "@tailwindcss/postcss": "4.3.5", postcss: "8.5.6" },
};

/** Every warm package and its exact version. */
export const WARM_PACKAGES: Readonly<Record<string, string>> = { ...WARM_STARTER.dependencies, ...WARM_STARTER.devDependencies };

type Deps = { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };

/**
 * Whether a package.json asks only for warm packages, each at the warm version or a range it
 * satisfies. Without a package.json there's nothing to install.
 */
export function onWarmStarter(pkg: Deps | null): boolean {
  if (!pkg) return true;
  return Object.entries({ ...pkg.dependencies, ...pkg.devDependencies }).every(([name, range]) => {
    const have = WARM_PACKAGES[name];
    return have !== undefined && typeof range === "string" && (range === have || (validRange(range) !== null && satisfies(have, range)));
  });
}
