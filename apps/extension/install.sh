#!/bin/sh
# Installs the Noveo Network extension by hand, for power users, until it's in the stores:
#   curl -fsSL https://noveo.dev/extension/install.sh | sh
#   curl -fsSL https://noveo.dev/extension/install.sh | sh -s -- firefox
# It downloads the extension for your browser, unpacks it to ~/Downloads/noveo-network-extension/<browser>,
# copies that folder's path, and opens your browser's extensions page. Browsers never let a script
# add an extension on its own, so the last step is yours: Load unpacked (or Load Temporary Add-on).
# Run it again to update; then press the extension's reload button.
set -eu

SITE="${NOVEO_SITE:-https://noveo.dev}"
DIR="${NOVEO_EXTENSION_DIR:-$HOME/Downloads/noveo-network-extension}"
want="${1:-}"

say() { printf '%s\n' "$*"; }
bold() { printf '\033[1m%s\033[0m\n' "$*"; }
die() { printf 'noveo: %s\n' "$*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || die "needs $1"; }
need curl
need unzip

os="$(uname -s)"
# The browsers this computer has, Chromium-based first: name, how to open a page in it.
found=""
add() { found="$found$1|$2
"; }
case "$os" in
  Darwin)
    for app in "Google Chrome" "Microsoft Edge" "Brave Browser" "Arc" "Vivaldi" "Chromium" "Firefox"; do
      [ -d "/Applications/$app.app" ] || [ -d "$HOME/Applications/$app.app" ] || continue
      add "$app" "open -a \"$app\""
    done ;;
  Linux)
    for bin in google-chrome google-chrome-stable microsoft-edge brave-browser vivaldi chromium chromium-browser firefox; do
      command -v "$bin" >/dev/null 2>&1 && add "$bin" "$bin"
    done ;;
  *) say "On Windows, use Git Bash or WSL, or download the zip from Noveo's Network dialog." ;;
esac

pick() { printf '%s' "$found" | grep -i -m1 "$1" || true; }
if [ -n "$want" ]; then line="$(pick "$want")"; [ -n "$line" ] || line="$want|"
else line="$(printf '%s' "$found" | head -n1)"; fi
[ -n "$line" ] || die "found no browser; pass one: sh -s -- chrome (or firefox)"
browser="${line%%|*}"
opener="${line#*|}"

case "$(printf '%s' "$browser" | tr 'A-Z' 'a-z')" in
  *firefox*) kind=firefox; page="about:debugging#/runtime/this-firefox" ;;
  *edge*) kind=chrome; page="edge://extensions" ;;
  *brave*) kind=chrome; page="brave://extensions" ;;
  *vivaldi*) kind=chrome; page="vivaldi://extensions" ;;
  *) kind=chrome; page="chrome://extensions" ;;
esac

target="$DIR/$kind"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
say "Downloading Noveo Network for ${browser}…"
curl -fsSL "$SITE/extension/noveo-network-$kind.zip" -o "$tmp/ext.zip"
rm -rf "$target"
mkdir -p "$target"
unzip -q "$tmp/ext.zip" -d "$target"
[ -f "$target/manifest.json" ] || die "the download has no manifest.json"
version="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$target/manifest.json" | head -n1)"

# The folder's path, ready to paste.
copied=""
for c in pbcopy wl-copy "xclip -selection clipboard" "xsel --clipboard --input" clip.exe; do
  set -- $c
  command -v "$1" >/dev/null 2>&1 || continue
  if [ "$kind" = firefox ]; then printf '%s' "$target/manifest.json" | $c 2>/dev/null && copied=1
  else printf '%s' "$target" | $c 2>/dev/null && copied=1; fi
  [ -n "$copied" ] && break
done

[ -n "$opener" ] && sh -c "$opener \"$page\"" >/dev/null 2>&1 || true

say ""
bold "Noveo Network $version is unpacked in $target"
say ""
if [ "$kind" = firefox ]; then
  say "In Firefox ($page):"
  say "  1. Load Temporary Add-on…"
  say "  2. Pick $target/manifest.json${copied:+ (the path is copied: paste it in the file picker)}"
  say "  It stays until Firefox restarts."
else
  say "In $browser ($page):"
  say "  1. Turn on Developer mode (top right)."
  say "  2. Load unpacked, and pick $target${copied:+ (the path is copied: in the Mac file picker, ⌘⇧G and paste)}"
fi
say "  Then reload Noveo."
