// How Vercel builds a project of each kind. Pure, so it's tested (scripts/vercel-build.test.mjs).

/**
 * The kinds built to dist/ by a command of ours: Expo's web export (Expo Router, output "single",
 * no Vercel preset), and Vite with the preview's base path (/preview/, in its config) put back to
 * the root. Every path that isn't a file falls back to the app.
 */
const TO_DIST: Record<string, string> = {
  expo: "npx expo export --platform web",
  vite: "npx vite build --base=/ --outDir=dist",
};
/** How Vercel builds each kind it takes. */
export function vercelBuild(kind: string) {
  const buildCommand = TO_DIST[kind];
  if (buildCommand) {
    const commands = { buildCommand, outputDirectory: "dist" };
    return {
      create: commands,
      settings: { framework: null, ...commands },
      extra: [{ path: "vercel.json", text: JSON.stringify({ rewrites: [{ source: "/(.*)", destination: "/" }] }, null, 2) + "\n" }],
    };
  }
  return { create: { framework: "nextjs" as const }, settings: { framework: "nextjs" as const }, extra: [] };
}
