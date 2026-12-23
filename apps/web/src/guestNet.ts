// The guest's network: ordinary https:// for every program in this tab's Linux, with nothing
// for them (or the agent) to know about it.
//
// The disk carries a small proxy (packages/guest/net/proxy.mjs). At boot this registers the host command
// it calls for each request (answered by src/guestFetch.ts with the page's netFetch), starts the
// proxy, trusts its CA, and puts HTTP_PROXY and friends in every login shell. With Noveo Relay's
// Wisp server paired (src/guestWisp.ts), the proxy tunnels straight out on real sockets instead.
// A disk baked before the proxy existed is left exactly as it was.
import { answerGuest, type CommandIo } from "./guestFetch";
import { relayedFetch, blockedLine } from "./net";
import { relayIsUp } from "./ui/modelNetwork";
import { setPageNet, unseal } from "./guestSecrets";

const PROXY_PORT = 41800;
const COMMAND = "noveo-net-fetch";

type Guest = {
  addCommand(name: string, handler: (ctx: CommandIo) => Promise<number>): Promise<void>;
  exec(file: string, args: readonly string[], opts?: Record<string, unknown>): Promise<{ exitCode: number | null; stdout: string; stderr: string }>;
};

// The CA goes into the system bundle (curl, git, apk, Python's ssl) and a copy of that bundle
// for the tools that read an environment variable instead; Bun takes NODE_EXTRA_CA_CERTS.
// The environment is set only while the proxy runs, so a shell never points at a dead one.
const PROFILE = `# The tab's network for this Linux (written at boot by Noveo: src/guestNet.ts).
if _p=$(cat /tmp/noveo-net/proxy.pid 2>/dev/null) && kill -0 "$_p" 2>/dev/null; then
  export HTTP_PROXY=http://127.0.0.1:${PROXY_PORT} HTTPS_PROXY=http://127.0.0.1:${PROXY_PORT}
  export http_proxy=$HTTP_PROXY https_proxy=$HTTPS_PROXY
  export NO_PROXY=localhost,127.0.0.1,::1,.localhost no_proxy=localhost,127.0.0.1,::1,.localhost
  export NODE_EXTRA_CA_CERTS=/home/user/.config/noveo-net/ca.pem
  export SSL_CERT_FILE=/home/user/.config/noveo-net/bundle.pem CURL_CA_BUNDLE=/home/user/.config/noveo-net/bundle.pem
  export GIT_SSL_CAINFO=/home/user/.config/noveo-net/bundle.pem REQUESTS_CA_BUNDLE=/home/user/.config/noveo-net/bundle.pem PIP_CERT=/home/user/.config/noveo-net/bundle.pem
fi
unset _p
`;

// $1: the mode ("direct" with the Relay's Wisp server, else "gateway"); $2: the profile above.
// Exits 3 on a disk without the proxy, 4 when it would not start.
const SETUP = `set -u
proxy=$HOME/.local/share/noveo-net/proxy.mjs
[ -f "$proxy" ] || exit 3
dir=$HOME/.config/noveo-net run=/tmp/noveo-net
mkdir -p "$dir" "$run" && chmod 700 "$dir"
printf '%s\\n' "$1" > "$dir/mode"
# The proxy writes its pid with no newline, so read would fail on it: cat.
alive() { p=$(cat "$run/proxy.pid" 2>/dev/null) && kill -0 "$p" 2>/dev/null; }
# One start at a time: two proxies starting together each made a CA, and the one that lost the port
# left its own on the disk, so programs trusted a certificate nobody serves.
if command -v flock > /dev/null; then exec 9> "$run/lock"; flock 9; fi
# A tab restored from a snapshot may still be in that state: start over with a new CA.
if alive && grep -q "in use" "$run/proxy.log" 2>/dev/null; then
  kill "$p"; i=0; while alive && [ $i -lt 50 ]; do sleep 0.1; i=$((i + 1)); done
  rm -f "$run/proxy.log" "$dir/ca.pem" "$dir/ca-key.pem"
fi
if ! alive; then
  rm -f "$run/proxy.pid"
  (cd / && env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy -u NODE_USE_ENV_PROXY setsid nohup "$HOME/.local/share/bun/bun" "$proxy" >> "$run/proxy.log" 2>&1 < /dev/null 9>&- &)
  i=0; while ! alive && [ $i -lt 600 ]; do sleep 0.1; i=$((i + 1)); done
  alive || { tail -3 "$run/proxy.log" >&2; exit 4; }
fi
sys=/etc/ssl/certs/ca-certificates.crt
key=$(sed -n 2p "$dir/ca.pem")
[ -f "$sys" ] && cat "$sys" "$dir/ca.pem" > "$dir/bundle.pem.new" && mv "$dir/bundle.pem.new" "$dir/bundle.pem"
if [ -f "$sys" ] && ! grep -qF "$key" "$sys"; then
  sudo -n sh -c 'mkdir -p /usr/local/share/ca-certificates && cp "$1" /usr/local/share/ca-certificates/noveo-net.crt && cat "$1" >> "$2"' sh "$dir/ca.pem" "$sys" || echo "the system trust store is read-only" >&2
fi
printf '%s' "$2" | sudo -n tee /etc/profile.d/noveo-net.sh > /dev/null || { echo "/etc/profile.d is read-only" >&2; exit 5; }
`;

/**
 * Under `pnpm dev` with APERTURE_URL, Linux's requests for Aperture's own host go through the dev
 * server's same-origin /aperture proxy, which Aperture takes without a CORS grant (the CLIs'
 * gateway, src/harness/gateways.ts). Everything else is fetched as asked.
 */
function devApertureUrl(input: RequestInfo | URL): RequestInfo | URL {
  if (!__APERTURE_HOST__ || typeof input !== "string") return input;
  const u = new URL(input);
  return u.protocol === "https:" && u.host === __APERTURE_HOST__ ? `${location.origin}/aperture${u.pathname}${u.search}` : input;
}

/** Sets up the guest's network; resolves once programs can use it (false when this disk can't). */
export async function startGuestNet(vm: Guest, note: (line: string) => void, { direct }: { direct: boolean }): Promise<boolean> {
  const t0 = performance.now();
  try {
    await vm.addCommand(COMMAND, (ctx) => answerGuest(ctx, {
      fetch: (input, init) => fetch(devApertureUrl(input), init),
      beyond: relayedFetch,
      // This page's own origin never needs the Relay, and its Service Worker keeps the packed harnesses.
      preferBeyond: (url) => relayIsUp() && new URL(url).origin !== location.origin,
      blocked: blockedLine,
      secure: location.protocol === "https:",
      unseal,
    }));
  } catch (e) {
    note(`guest network: host commands unavailable (${(e as Error).message}); only the npm registry is reachable`);
    return false;
  }
  const r = await vm.exec("sh", ["-lc", SETUP, "sh", direct ? "direct" : "gateway", PROFILE]).catch((e: Error) => ({ exitCode: 1, stdout: "", stderr: e.message }));
  if (r.exitCode === 3) {
    note(direct
      ? "guest network: real sockets through Noveo Relay; this disk has no HTTP proxy"
      : "guest network: this disk has no proxy yet (a re-bake adds it); only the npm registry is reachable");
    return false;
  }
  if (r.exitCode !== 0) {
    note(`guest network: setup failed (${r.exitCode}): ${r.stderr.trim().split("\n").slice(-2).join(" ").slice(0, 300)}`);
    return false;
  }
  // Only then can a harness's keys stay in the page (src/guestSecrets.ts).
  setPageNet(!direct);
  note(`guest network: ${direct ? "real sockets through Noveo Relay" : "through the page"}, ready in ${((performance.now() - t0) / 1000).toFixed(1)} s${r.stderr.trim() ? ` (${r.stderr.trim()})` : ""}`);
  return true;
}
