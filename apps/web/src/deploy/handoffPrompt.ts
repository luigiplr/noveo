// The prompt "Use your agent" copies (./handoff): what the .zip holds and what to do with it, by
// the project's kind. Pure, so it is the same in the dialog and on the clipboard, and tested.
export type Handoff = { kind: string; projectName: string; file: string; site?: string; folders?: string[] };

/** The prompt for the visitor's own agent. Pure, so it's the same in the dialog and on the clipboard. */
export function handoffPrompt(h: Handoff): string {
  const where = `The files are in ${h.file}, in my Downloads folder.`;
  if (h.kind === "wordpress") {
    const site = h.site ? new URL(h.site).host : "my live site";
    const folders = h.folders?.length ? `It holds ${h.folders.map((f) => `wp-content/${f}`).join(", ")}.` : "It holds the plugin and theme folders I changed.";
    return `Update my WordPress site at ${site} with the changes I made in Noveo, a browser IDE.

${where} ${folders}

1. Back up the live site first, files and database.
2. Compare each folder in the .zip with the live copy and show me the diff before you change anything.
3. Replace only those folders under wp-content. Leave uploads, other plugins and the database alone.
4. Clear any caches, then load the home page and /wp-admin/ to check nothing broke.

If you don't know how to reach the server (SSH, SFTP or WP-CLI), ask me.`;
  }
  if (h.kind === "expo") {
    return `Ship my Expo app, ${h.projectName}, which I built in Noveo, a browser IDE.

${where}

1. Unzip it. If this folder is already the app's repo, show me the diff before you copy anything over.
2. Run npm install, then npx expo start to check it runs.
3. Build it with EAS: npx eas-cli build --platform all. Ask me which platforms and profile first.
4. Use my Expo account. Ask before you create or change any signing credentials or store listings.`;
  }
  return `Bring the changes I made in Noveo, a browser IDE, into this repo. The app is ${h.projectName}.

${where}

1. Unzip it next to the repo, not over it.
2. Compare it with the repo and list what changed. Skip node_modules, build output and lockfile noise.
3. Apply the changes on a new branch, run the build and the tests, and open a pull request.
4. Don't touch .env files. Tell me which environment variables the app expects.`;
}
