// The find_unused tool: files, exports and dependencies nothing in the project uses, from knip.
// Projects run on an emulated CPU in the tab, so dead code costs on every install, build and check.
// knip is installed once into Linux beside the other checkers (src/diagnostics.ts), but apart from
// them: it's a Node program (its parser and resolver are native), slower than oxlint, so it runs
// when the agent asks, not after every turn. New projects ship a knip.jsonc where knip can't see a
// use on its own (src/frameworks.ts); a project's own config always wins, as knip finds it itself.
// --cache keeps each file's analysis in node_modules/.cache/knip: a second run is about twice as fast.
// And when no file in the project changed since the last report (node_modules/.cache/noveo-unused,
// stamped with when that run started), the report is given again without running knip at all.

import { TOOLS } from "./diagnostics.ts";
import { GUEST_BUN } from "./guestBun.ts";

/** Exact, at least two weeks old (AGENTS.md). */
export const KNIP_VERSION = "6.49.0";

const INSTALL_FAILED = 98;
const NO_PACKAGES = 97;

/**
 * The shell command, run in the app's folder: install knip once into `dir`, then report. `run`
 * starts knip's launcher, a `#!/usr/bin/env node` script, on Bun: Linux has no Node.
 */
export function unusedCommand(dir = `${TOOLS}/knip`, run = `${GUEST_BUN} --bun`): string {
  const knip = `${dir}/node_modules/.bin/knip`;
  return `T=${dir}
if ! { [ -x "${knip}" ] && [ "$(cat "$T/.version" 2>/dev/null)" = "${KNIP_VERSION}" ]; }; then
  mkdir -p "$T" && (cd "$T" && echo '{"private":true}' > package.json && bun add knip@${KNIP_VERSION} >/tmp/noveo-knip.log 2>&1) && echo "${KNIP_VERSION}" > "$T/.version" || exit ${INSTALL_FAILED}
fi
[ -f package.json ] && [ -d node_modules ] || exit ${NO_PACKAGES}
C=node_modules/.cache/noveo-unused-${KNIP_VERSION}
if [ -f "$C/report" ] && [ -z "$(find . \\( -path ./node_modules -o -path ./.next -o -path ./.git \\) -prune -o -newer "$C/report" -print 2>/dev/null | head -n 1)" ]; then cat "$C/report"; exit 0; fi
mkdir -p "$C" && touch "$C/started"
${run} "${knip}" --cache --no-progress --no-exit-code > "$C/next" 2>&1
s=$?; cat "$C/next"
[ $s -eq 0 ] && mv "$C/next" "$C/report" && touch -r "$C/started" "$C/report"
exit $s`;
}

// knip's default reporter: a "Unused files (2)" heading, then one line per finding, which still
// reads when the guest's output cap cuts a long report short.
const HEADING = /^[A-Z][\w ]+ \(\d+\)$/;

/** What the agent reads, from the command's exit code and output. */
export function formatUnused(code: number | null, output: string, maxLines = 80): string {
  if (code === null) return "knip took too long and was stopped. Try again once the dev server is idle.";
  if (code === INSTALL_FAILED) return "knip couldn't be installed (see /tmp/noveo-knip.log in Linux).";
  if (code === NO_PACKAGES) return "The project's packages aren't installed yet; knip needs them to read its config. Start the preview first.";
  const lines = output.split("\n").map((l) => l.trimEnd()).filter(Boolean);
  if (!lines.some((l) => HEADING.test(l))) {
    return lines.length ? `knip failed:\n${lines.slice(0, 20).join("\n")}` : "Nothing unused.";
  }
  const shown = lines.slice(0, maxLines).join("\n");
  const more = lines.length > maxLines ? `\n…and ${lines.length - maxLines} more lines.` : "";
  return `${shown}${more}

Delete what's unused, and drop \`export\` from what's only used in its own file. If knip is wrong (something loaded by a path in a config or HTML), add it to knip.jsonc's "entry" or "ignoreDependencies" instead.`;
}
