// Small jobs Noveo runs in the guest before a CLI or a dev server starts, as POSIX sh with jq
// (scripts/bake-disk.mjs installs it) and the disk's curl, sha512sum and busybox. A shell
// starts in about 4 ms on the emulated CPU, Bun in about 40 (100 to 140 ms for these jobs),
// and some of them run on every start. Each writes its file whole: into a temporary file, then
// renamed over it. Pure strings, with no imports, so scripts/guest-scripts.test.mjs runs them.
// The long-running ones (the network and registry proxies, the Postgres bridge) and the session
// reader for handoffs (src/harness/handoff.ts) stay on Bun.
//
// Written as ordinary template strings: a shell `${…}` is escaped as `\${…}`.

/**
 * Claude Code's first-run answers in ~/.claude.json, so it opens straight into a session in the
 * project: `sh -c CLAUDE_FIRST_RUN sh <project dir> <light|dark>`. A file that isn't a JSON
 * object starts again from {}. No secrets: the key stays in the environment.
 */
export const CLAUDE_FIRST_RUN = `f="$HOME/.claude.json"
{ jq -e 'type == "object"' "$f" >/dev/null 2>&1 && cat "$f" || echo '{}'; } |
  jq --arg dir "$1" --arg theme "$2" '
    .hasCompletedOnboarding = true
    | .bypassPermissionsModeAccepted = true
    | .theme = (.theme // $theme)
    | .projects[$dir] = ((.projects[$dir] // {}) + { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true })' > "$f.noveo" &&
  mv "$f.noveo" "$f"`;

/**
 * pi's Anthropic and OpenAI providers pointed at a gateway, or back at their own APIs, in
 * ~/.pi/agent/models.json (src/harness/piModels.ts): `sh -c PI_GATEWAY sh '<{"anthropic":url,
 * "openai":url} or {}>'`. The URLs put there last time (.noveo-gateway.json) are taken out
 * first; the person's own entries stay, and a models.json that isn't a JSON object is left alone.
 */
export const PI_GATEWAY = `dir="$HOME/.pi/agent" file="$HOME/.pi/agent/models.json" mark="$HOME/.pi/agent/.noveo-gateway.json"
if [ -e "$file" ]; then jq -e 'type == "object"' "$file" >/dev/null 2>&1 || exit 0; cur=$(cat "$file"); else cur='{}'; fi
last=$(jq -c 'if type == "object" then . else {} end' "$mark" 2>/dev/null) || last='{}'
new=$(printf '%s' "$cur" | jq --argjson want "$1" --argjson last "$last" '
  .providers = (.providers // {})
  | reduce ("anthropic", "openai") as $id (.;
      ((.providers[$id] // {})
        | if $last[$id] and .baseUrl == $last[$id] then del(.baseUrl) else . end
        | if $want[$id] then .baseUrl = $want[$id] else . end) as $p
      | if ($p | length) > 0 then .providers[$id] = $p else del(.providers[$id]) end)
  | if (.providers | length) == 0 then del(.providers) else . end') || exit 1
mkdir -p "$dir"
if [ "$(printf '%s' "$new" | jq -cS .)" != "$(printf '%s' "$cur" | jq -cS .)" ]; then printf '%s\\n' "$new" > "$file.noveo" && mv "$file.noveo" "$file"; fi
printf '%s' "$1" > "$mark"`;

/**
 * Noveo's sign-in providers merged into pi's models.json (src/harness/signIns.ts), given as JSON
 * on stdin: its own "noveo-…" entries replaced, the person's kept, and openai-codex's apiKey set,
 * or cleared when Noveo had set it ("$NOVEO_SIGNIN_…"). An unreadable file starts again from {}.
 */
export const PI_SIGNINS = `dir="\${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}"
file="$dir/models.json"
cur=$(jq -c 'if type == "object" then . else {} end' "$file" 2>/dev/null) || cur='{}'
ours=$(cat)
mkdir -p "$dir"
printf '%s' "$cur" | jq --argjson ours "$ours" '
  .providers = ((.providers // {})
    | with_entries(select(.key | startswith("noveo-") | not))
    | if (.["openai-codex"].apiKey | type) == "string" and (.["openai-codex"].apiKey | startswith("$NOVEO_SIGNIN_"))
      then (.["openai-codex"] |= del(.apiKey)) | (if (.["openai-codex"] | length) == 0 then del(.["openai-codex"]) else . end)
      else . end
    | reduce ($ours | to_entries[]) as $e (.; .[$e.key] = (if $e.key == "openai-codex" then ((.[$e.key] // {}) + $e.value) else $e.value end)))' > "$file.noveo" &&
  mv "$file.noveo" "$file"`;

/** The packages package.json lists that node_modules lacks, one per line; run in the project folder. */
export const MISSING_DEPS = `jq -r '((.dependencies // {}) + (.devDependencies // {})) | keys[]' package.json |
  while IFS= read -r n; do [ -f "node_modules/$n/package.json" ] || printf '%s\\n' "$n"; done`;

/**
 * Downloads a file checked against its SHA-512, with the bytes so far in a progress file the page
 * reads: `sh -c FETCH sh <url> <out> <sha512 hex> <progress file>`. Through the tab's network in a
 * login shell (curl takes HTTPS_PROXY and the proxy's CA from it, src/guestNet.ts).
 */
export const FETCH = `url=$1 out=$2 sum=$3 progress=$4
curl -sSfL -o "$out" "$url" & pid=$!
while kill -0 "$pid" 2>/dev/null; do [ -f "$out" ] && stat -c %s "$out" > "$progress"; sleep 0.5; done
wait "$pid" || { echo "download failed: $url" >&2; exit 2; }
stat -c %s "$out" > "$progress"
echo "$sum  $out" | sha512sum -c -s || { echo "the download didn't match npm's checksum" >&2; exit 3; }`;
