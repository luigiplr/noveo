import { useEffect, useState } from "react";
import Cable from "lucide-react/icons/cable";
import Check from "lucide-react/icons/check";
import ChevronDown from "lucide-react/icons/chevron-down";
import CircleAlert from "lucide-react/icons/circle-exclamation-point";
import Copy from "lucide-react/icons/copy";
import Search from "lucide-react/icons/search";
import Wifi from "lucide-react/icons/wifi";
import { Button } from "@/components/ui/button";
import { TextLink } from "@/components/ui/text-link";
import { Input } from "@/components/ui/input";
import {
  apertureCandidates, apertureOrigin, corsGrant, findAperture, probeAperture, saveTailnet, savedTailnet, tailnetName,
  type Probe,
} from "@/ui/aperture";
import { cn } from "@/ui/utils";
import { RELAY_EVENT } from "@/relay";
import { Spinner } from "@/components/ui/spinner";

const hostOf = (url: string) => url.replace(/^https:\/\//, "");

type Said = { ok: boolean; text: string; relay?: string };

/** One line on what a probe found, whether it is good news, and (`relay`) a URL Noveo Relay would reach. */
function say(p: Probe | null, tailnet: string): Said {
  const site = location.host;
  if (!p) return { ok: false, text: tailnet ? `Nothing answered at aperture.${tailnetName(tailnet)}.` : "Not on a tailnet with Aperture." };
  const host = hostOf(p.url);
  switch (p.result) {
    case "works": return { ok: true, text: p.relayed ? `Found ${host} through Noveo Relay` : `Found ${host}` };
    case "noaccess": return { ok: false, text: `Found ${host}, but your login has no models there. Ask your Aperture admin for a grant.` };
    case "blocked":
      if (p.relayed) return { ok: false, text: `${host} answered, but not with a model list.` };
      return host.includes(".")
        ? { ok: false, text: `Found it, but it blocks browser requests. Add ${site} to its allowed origins, or use Noveo Relay.`, relay: `${p.url}/v1/models` }
        : { ok: false, text: "Something answers at aperture. Enter your tailnet name." };
    case "denied": return { ok: false, text: "Chrome is keeping this site off your local network. Allow it in site settings." };
    case "timeout": return { ok: false, text: `${host} didn't answer.` };
    default: return { ok: false, text: "Not on a tailnet with Aperture." };
  }
}

/** Aperture's page: find it on the tailnet, check it, and the grant an admin adds. */
export function ApertureSetup({ baseUrl, onFound }: { baseUrl: string; onFound: (baseUrl: string) => void }) {
  const fromUrl = /\.ts\.net/.test(baseUrl) ? tailnetName(baseUrl) : "";
  // Under `pnpm dev` the dev server already knows which Aperture it forwards to: start from it.
  const [tailnet, setTailnet] = useState(() => fromUrl || savedTailnet() || (__APERTURE_HOST__ ? tailnetName(__APERTURE_HOST__) : ""));
  const [busy, setBusy] = useState<"find" | "check" | null>(null);
  const [tried, setTried] = useState<string[]>([]);
  const [result, setResult] = useState<Said | null>(null);
  const [admin, setAdmin] = useState(false);
  const [copied, setCopied] = useState(false);
  const proxied = __APERTURE__ && baseUrl.startsWith(location.origin);

  async function find() {
    setBusy("find");
    setResult(null);
    setTried(apertureCandidates(tailnet).map(hostOf));
    if (tailnet.trim()) saveTailnet(tailnetName(tailnet));
    const { pick } = await findAperture(tailnet);
    const said = say(pick, tailnet);
    setResult(said);
    if (pick?.result === "blocked" && !pick.relayed && pick.url.includes(".")) setAdmin(true);
    // Fill in what answered by its full name; under `pnpm dev` the proxy stays unless the direct URL works.
    if (pick && pick.url.includes(".") && (pick.result === "works" || !proxied)) {
      onFound(`${pick.url}/v1`);
      setTailnet(tailnetName(pick.url));
    }
    setBusy(null);
  }

  async function check() {
    setBusy("check");
    setResult(null);
    setTried([hostOf(apertureOrigin(baseUrl))]);
    const p = await probeAperture(baseUrl);
    setResult(say(p, ""));
    if (p.result === "blocked" && !p.relayed && p.url.includes(".")) setAdmin(true);
    setBusy(null);
  }

  // Through the dev server's proxy there is nothing to find: check it once, by itself.
  const proxyCheck = proxied ? baseUrl : null;
  const [checking, setChecking] = useState<string | null>(null);
  if (checking !== proxyCheck) {
    setChecking(proxyCheck);
    if (proxyCheck !== null) setBusy("check");
  }
  useEffect(() => {
    if (!proxied) return;
    void probeAperture(baseUrl).then((p) => {
      setResult(p.result === "works" ? { ok: true, text: `Works through the dev server${__APERTURE_HOST__ ? `, to ${__APERTURE_HOST__}` : ""}.` } : say(p, ""));
      setBusy(null);
    });
  }, [proxied, baseUrl]);

  const needsTailnet = !tailnet || (result && !result.ok && result.text.includes("tailnet name"));
  let validBase = false;
  try { validBase = !!new URL(baseUrl).hostname; } catch {}

  return (
    <div className="space-y-2.5">
      {/* Tailnet addresses count as the local network, so Chrome asks first: say so before it does. */}
      {!proxied && <p className="text-xs text-muted-foreground">Your browser may ask to let Noveo reach devices on your network. That's how it finds Aperture on your tailnet.</p>}
      <div className="flex flex-wrap items-center gap-2">
        {!proxied && <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => void find()} disabled={busy !== null}>
          {busy === "find" ? <Spinner /> : <Search className="size-3.5" />} Find Aperture
        </Button>}
        {needsTailnet && !proxied && (
          <Input
            value={tailnet}
            onChange={(e) => setTailnet(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && busy === null) void find(); }}
            placeholder="Tailnet name"
            aria-label="Tailnet name"
            spellCheck={false}
            autoComplete="off"
            className="h-8 min-w-0 flex-1 basis-40 font-mono text-xs"
          />
        )}
        <Button variant="ghost" size="sm" className="h-8 gap-1.5" onClick={() => void check()} disabled={busy !== null || !validBase}>
          {busy === "check" ? <Spinner /> : <Wifi className="size-3.5" />} Check connection
        </Button>
      </div>

      {(busy || result) && (
        <div className="space-y-0.5 text-xs" aria-live="polite">
          {result && (
            <p className={cn("flex items-start gap-1.5", result.ok ? "text-foreground" : "text-muted-foreground")}>
              {result.ok ? <Check className="mt-px size-3.5 shrink-0 text-ok" /> : <CircleAlert className="mt-px size-3.5 shrink-0" />}
              <span>{result.text}</span>
            </p>
          )}
          {result?.relay && (
            <Button
              variant="outline"
              size="sm"
              className="mt-1.5 h-7 gap-1.5"
              onClick={() => window.dispatchEvent(new CustomEvent(RELAY_EVENT, { detail: { url: result.relay } }))}
            >
              <Cable className="size-3.5" /> Set up Relay
            </Button>
          )}
          {tried.length > 0 && !proxied && <p className="font-mono text-2xs text-muted-foreground">{busy ? "Trying" : "Tried"} {tried.join(", ")}</p>}
        </div>
      )}

      <div>
        <button
          type="button"
          onClick={() => setAdmin((a) => !a)}
          className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          aria-expanded={admin}
        >
          <ChevronDown className={cn("size-3.5 transition-transform", !admin && "-rotate-90")} /> Setup for your admin
        </button>
        {admin && (
          <div className="mt-2 space-y-2 border-l pl-4">
            <p className="text-xs text-muted-foreground">
              Aperture turns away browser requests until a grant allows this site. Add this in Aperture under Settings, Grants.{" "}
              <TextLink href="https://tailscale.com/docs/aperture/configuration" target="_blank" rel="noopener">Docs</TextLink>
            </p>
            <div className="relative">
              <pre className="max-h-56 overflow-auto rounded-md border bg-surface p-3 font-mono text-2xs leading-relaxed">{corsGrant()}</pre>
              <Button
                variant="ghost"
                size="icon"
                className="absolute top-1.5 right-1.5 size-7"
                aria-label="Copy grant"
                onClick={() => { void navigator.clipboard?.writeText(corsGrant()).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}
              >
                {copied ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
