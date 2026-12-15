// The two ways Noveo reaches a site that blocks browser tabs, shown the same in Settings → Network
// and in the dialog a blocked request opens (NetworkRelayDialog): the Noveo Network browser
// extension (src/extension.ts) and the Noveo Relay app (src/relay.ts), side by side, each with its
// state and its setup in place. The points picture above them (networkScene.ts) shows the wall and
// the way each one goes around it, the one in use brightest; pointing at a card lights its way.
// The person picks which one carries requests (Automatic, the default, is the menu bar app
// whenever it's open, being the more capable: any site plus databases and other servers; else the
// extension). src/ui/modelNetwork.ts keeps the choice; src/net.ts follows it.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import ArrowDownToLine from "lucide-react/icons/arrow-down-to-line";
import Check from "lucide-react/icons/check";
import ChevronDown from "lucide-react/icons/chevron-down";
import ChevronRight from "lucide-react/icons/chevron-right";
import Copy from "lucide-react/icons/copy";
import Monitor from "lucide-react/icons/monitor";
import PlugZap from "lucide-react/icons/plug-zap";
import Puzzle from "lucide-react/icons/puzzle";
import RefreshCw from "lucide-react/icons/refresh-cw";
import RotateCw from "lucide-react/icons/rotate-cw";
import Sparkles from "lucide-react/icons/sparkles";
// simple-icons has no Windows logo (Microsoft asked for it to be removed), so all three come from Phosphor, in one style.
import { AppleLogoIcon, LinuxLogoIcon, WindowsLogoIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel } from "@/components/ui/field";
import { EXTENSION_OFFERED, extensionPresent, extensionUpdate, extensionVersion } from "@/extension";
import { RELAY_NEEDS_TLS, RELAY_URL, relayHealthy, relayPair, relayPaired, saveRelayToken } from "@/relay";
import { setRelayUp } from "@/ui/settings";
import { onWayPreference, setWayPreference, wayPreference, type WayPreference } from "@/ui/modelNetwork";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useTheme } from "@/ui/theme";
import { cn } from "@/ui/utils";
import { NET_LAYOUT } from "./netLayout";
import { Spinner } from "@/components/ui/spinner";
import { StatusDot } from "@/components/ui/status-dot";
import { Badge } from "@/components/ui/badge";

const DOWNLOADS = {
  mac: "https://github.com/luigiplr/noveo/releases/latest/download/noveo-relay-macos.zip",
  windows: "https://github.com/luigiplr/noveo/releases/latest/download/noveo-relay-windows.exe",
  linux: "https://github.com/luigiplr/noveo/releases/latest/download/noveo-relay-linux.AppImage",
};
/** The extension's builds, served by the site itself (scripts/stage-assets.mjs packs them on each deploy). */
const EXTENSION = { chrome: "/extension/noveo-network-chrome.zip", firefox: "/extension/noveo-network-firefox.zip" };
const SITE = "https://noveo.dev";

/** The one-line installer (apps/extension/install.sh), from this site; for Firefox it says so. */
function installCommand(firefox: boolean) {
  const site = location.origin;
  const env = site === SITE ? "" : `NOVEO_SITE=${site} `;
  return `curl -fsSL ${site}/extension/install.sh | ${env}sh${firefox ? " -s -- firefox" : ""}`;
}
/** A prompt for the person's own coding agent (Claude Code, Codex...) to set the extension up with them. */
function aiPrompt(firefox: boolean) {
  return [
    "Help me install the Noveo Network browser extension by hand (it isn't in the stores yet).",
    `1. Read this script, then run it: ${installCommand(firefox)}`,
    "   It downloads the extension, unpacks it under ~/Downloads/noveo-network-extension, copies the folder's path and opens my browser's extensions page.",
    firefox
      ? "2. Walk me through Load Temporary Add-on in about:debugging, picking the manifest.json it printed."
      : "2. Walk me through turning on Developer mode and choosing Load unpacked with the folder it printed.",
    "3. Then tell me to reload Noveo. Don't change anything else on my computer.",
  ].join("\n");
}

type Way = "extension" | "relay";
type Os = keyof typeof DOWNLOADS;
const OS_LABEL: Record<Os, string> = { mac: "macOS", windows: "Windows", linux: "Linux" };
const OS_LOGO: Record<Os, typeof AppleLogoIcon> = { mac: AppleLogoIcon, windows: WindowsLogoIcon, linux: LinuxLogoIcon };

/**
 * The picture and both cards. `compact`: a shorter picture, the short install, and one column unless `wide` (a dialog with room for two).
 * `onReady`: a way has just been set up (the dialog says to try again).
 */
export function NetworkWays({ compact = false, wide = false, onReady }: { compact?: boolean; wide?: boolean; onReady?: (way: Way) => void }) {
  const [ext, setExt] = useState<boolean | null>(null);
  const [relay, setRelay] = useState<boolean | null>(null);
  const [hover, setHover] = useState<Way | null>(null);

  const findExtension = () => {
    setExt(null);
    void extensionPresent().then((found) => { setExt(found); if (found) onReady?.("extension"); });
  };
  useEffect(() => {
    void extensionPresent().then(setExt);
    void relayPaired().then(async (paired) => {
      const up = paired ? await relayHealthy() : false;
      setRelay(up);
      setRelayUp(up);
    });
  }, []);

  const pref = useSyncExternalStore(onWayPreference, wayPreference, wayPreference);
  // The extension is shown when the app offers it, or when it is already installed.
  const offerExt = EXTENSION_OFFERED || ext === true;
  const using: Way | null =
    pref === "extension" ? (ext ? "extension" : null) :
    pref === "relay" ? (relay ? "relay" : null) :
    relay ? "relay" : ext ? "extension" : null;
  // How strongly each way runs: in use or pointed at, bright; set up but second, faint; not set up, a trace.
  const over = !offerExt ? 0 : hover === "extension" || (!hover && using === "extension") ? 1 : hover ? 0.1 : ext ? 0.5 : 0.15;
  const under = hover === "relay" || (!hover && using === "relay") ? 1 : hover ? 0.1 : relay ? 0.45 : 0.15;
  const status = using === "extension" ? "Connected through the extension" : using === "relay" ? "Connected through the desktop app" : null;

  return (
    <div className="min-w-0 space-y-3">
      <NetworkPicture open over={over} under={under} connected={!!using} className={cn("overflow-hidden rounded-xl border bg-surface/40", compact ? "h-28" : "h-44")}>
        {status && (
          <span className="absolute top-2.5 left-2.5 flex items-center gap-1.5 rounded-full border bg-background/80 px-2 py-0.5 text-2xs font-medium text-foreground backdrop-blur" role="status">
            <StatusDot tone="ok" />{status}
          </span>
        )}
        <PictureLabel x={NET_LAYOUT.tabX} y={NET_LAYOUT.midY + 0.25}>Your session</PictureLabel>
        <PictureLabel x={NET_LAYOUT.siteX} y={NET_LAYOUT.midY + 0.25}>The internet</PictureLabel>
        {offerExt && <PictureLabel x={0.66} y={NET_LAYOUT.overY + 0.04} lit={over >= 0.5} chip={<Puzzle className="size-3" />}>Browser extension</PictureLabel>}
        <PictureLabel x={0.66} y={NET_LAYOUT.underY - 0.08} lit={under >= 0.45} chip={<Monitor className="size-3" />}>Menu bar app</PictureLabel>
      </NetworkPicture>

      {ext && relay && <WayPicker value={pref} />}
      <div className={cn("grid gap-3", offerExt && (!compact || wide) && "sm:grid-cols-2")}>
        {offerExt && <ExtensionCard compact={compact} found={ext} inUse={using === "extension"} backup={!!ext && using === "relay"} onCheck={findExtension} onHover={(on) => setHover(on ? "extension" : null)} />}
        <RelayCard
          ranked={offerExt} up={relay} inUse={using === "relay"} onHover={(on) => setHover(on ? "relay" : null)}
          onUp={(up) => { setRelay(up); setRelayUp(up); if (up) onReady?.("relay"); }}
        />
      </div>
      <p className="text-2xs text-muted-foreground">
        {offerExt
          ? "The menu bar app is the most powerful: it reaches databases and other servers too. With both, Noveo uses the app when it's open. Nothing goes through our servers."
          : "It connects from your own computer. Nothing goes through our servers."}
      </p>
    </div>
  );
}

const WAYS: { value: WayPreference; label: string; hint: string }[] = [
  { value: "auto", label: "Automatic", hint: "The menu bar app when it's open, the extension otherwise." },
  { value: "relay", label: "Menu bar app", hint: "Only the menu bar app." },
  { value: "extension", label: "Extension", hint: "Only the extension, even with the app open." },
];

/** Which one carries requests, when both are set up. */
function WayPicker({ value }: { value: WayPreference }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <span id="net-way" className="text-ui font-medium">Use</span>
      <ToggleGroup type="single" variant="outline" size="sm" value={value} onValueChange={(v) => { if (v) setWayPreference(v as WayPreference); }} aria-labelledby="net-way">
        {WAYS.map((w) => <ToggleGroupItem key={w.value} value={w.value} className="h-7 px-2.5 text-xs">{w.label}</ToggleGroupItem>)}
      </ToggleGroup>
      <span className="text-xs text-muted-foreground">{WAYS.find((w) => w.value === value)?.hint}</span>
    </div>
  );
}

/** A word over the picture, at a fraction of its size. */
function PictureLabel({ x, y, lit, above, chip, children }: { x: number; y: number; lit?: boolean; above?: boolean; chip?: React.ReactNode; children: React.ReactNode }) {
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute flex -translate-x-1/2 items-center gap-1 text-2xs font-medium whitespace-nowrap transition-colors duration-500",
        above && "-translate-y-full",
        chip && "rounded-full border bg-background/85 px-2 py-0.5 backdrop-blur",
        chip && lit && "border-agent/40",
        lit ? "text-agent" : "text-muted-foreground",
      )}
      style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
    >
      {chip}{children}
    </span>
  );
}

function Card({ icon, title, tag, badge, on = false, onHover, children }: { icon: React.ReactNode; title: string; tag?: React.ReactNode; badge: React.ReactNode; on?: boolean; onHover: (on: boolean) => void; children: React.ReactNode }) {
  return (
    <section
      onPointerEnter={() => onHover(true)} onPointerLeave={() => onHover(false)}
      onFocus={() => onHover(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) onHover(false); }}
      className={cn("@container flex min-w-0 flex-col gap-2.5 rounded-xl border p-3.5 transition-colors", on ? "border-ok/30 bg-ok/[0.03]" : "hover:border-foreground/20")}
    >
      <div className="flex items-center gap-2">
        <span className={cn("grid size-7 shrink-0 place-items-center rounded-lg", on ? "bg-ok/15 text-ok" : "bg-muted text-foreground")}>{icon}</span>
        <p className="flex min-w-0 flex-1 items-center gap-1.5 text-ui font-medium"><span className="truncate">{title}</span>{tag}</p>
        {badge}
      </div>
      {children}
    </section>
  );
}

/** A way that works: a live line saying so, what it gives the session, and its few actions. */
function Connected({ line, detail, gives, children }: { line: string; detail?: string; gives: string[]; children?: React.ReactNode }) {
  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2.5 rounded-lg border border-ok/20 bg-background/70 px-3 py-2">
        <span className="relative flex size-2 shrink-0" aria-hidden>
          <span className="absolute inset-0 animate-ping rounded-full bg-ok/50 [animation-duration:2.4s]" />
          <span className="relative size-2 rounded-full bg-ok" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium">{line}</p>
          {detail && <p className="truncate font-mono text-2xs text-muted-foreground">{detail}</p>}
        </div>
      </div>
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-2xs text-muted-foreground">
        {gives.map((g) => <li key={g} className="flex items-center gap-1"><Check className="size-3 text-ok" />{g}</li>)}
      </ul>
      {children && <div className="flex flex-wrap items-center gap-1">{children}</div>}
    </div>
  );
}

function ExtensionCard({ compact, found, inUse, backup, onCheck, onHover }: { compact: boolean; found: boolean | null; inUse: boolean; backup: boolean; onCheck: () => void; onHover: (on: boolean) => void }) {
  const [steps, setSteps] = useState(false);
  const [update, setUpdate] = useState<string | null>(null);
  useEffect(() => { if (found) void extensionUpdate().then(setUpdate); }, [found]);
  const check = (
    <Button size="sm" variant="ghost" className="h-8 text-muted-foreground" onClick={onCheck} disabled={found === null}>
      <RefreshCw className={cn("size-3.5", found === null && "animate-spin")} /> Check again
    </Button>
  );
  const firefox = /Firefox\//.test(navigator.userAgent);
  const badge = found === null ? <Spinner className="text-muted-foreground" /> : inUse ? <Badge variant="ok">In use</Badge> : update ? <Badge variant="agent">Update</Badge> : backup ? <Badge variant="muted">Backup</Badge> : found ? <Badge variant="agent">Installed</Badge> : <Badge variant="muted">Not installed</Badge>;
  return (
    <Card icon={<Puzzle className="size-3.5" />} title="Browser extension" badge={badge} on={!!found} onHover={onHover}>
      {!found && <p className="text-xs leading-relaxed text-muted-foreground">Lets your session reach any website, from this browser. For Chrome, Edge, Brave, Arc and Firefox. It isn't in the stores yet, so you add it by hand.</p>}
      {found ? (
        <>
          <Connected line={inUse ? "Connected" : "Installed"} detail={`Noveo Network ${extensionVersion() ?? ""}`.trim()} gives={["Any website", "From this browser"]} />
          {update && (
            <div className="space-y-1.5">
              <p className="text-xs text-muted-foreground">Version {update} is out. Run the installer again and the extension reloads itself.</p>
              <CopyLine text={installCommand(firefox)} />
            </div>
          )}
        </>
      ) : compact ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" className="h-8" onClick={() => setSteps((s) => !s)} aria-expanded={steps}>
              <ChevronRight className={cn("size-3.5 transition-transform", steps && "rotate-90")} /> Install
            </Button>
            {check}
          </div>
          {steps ? <ManualInstall firefox={firefox} /> : <p className="text-2xs text-muted-foreground">Not in the stores yet. Installing it by hand takes a minute.</p>}
        </>
      ) : (
        <>
          <ManualInstall firefox={firefox} />
          <div className="mt-auto -ml-2.5">{check}</div>
        </>
      )}
    </Card>
  );
}

/** `ranked`: shown beside the extension, so it says which is the stronger of the two. */
function RelayCard({ ranked, up, inUse, onUp, onHover }: { ranked: boolean; up: boolean | null; inUse: boolean; onUp: (up: boolean) => void; onHover: (on: boolean) => void }) {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  // Looking for the app every few seconds, so opening it is enough to connect.
  const [waiting, setWaiting] = useState(false);
  const [byHand, setByHand] = useState(false);
  const windows = /Windows/i.test(navigator.userAgent);
  const linux = /Linux/i.test(navigator.userAgent) && !/Android/i.test(navigator.userAgent);
  const os: Os = windows ? "windows" : linux ? "linux" : "mac";

  // A request to 127.0.0.1 makes the browser ask for local network access (src/relay.ts), so
  // the card only looks on its own once that's allowed; otherwise after Download or Connect.
  useEffect(() => {
    if (up !== false) return;
    let gone = false;
    void navigator.permissions?.query({ name: "local-network-access" as PermissionName })
      .then((p) => { if (!gone && p.state === "granted") setWaiting(true); })
      .catch(() => {});
    return () => { gone = true; };
  }, [up]);
  useEffect(() => {
    if (!waiting || up) return;
    let gone = false;
    const look = async () => { if (!gone && await relayPair() && !gone) { setWaiting(false); onUp(true); } };
    void look();
    const t = setInterval(() => void look(), 2500);
    return () => { gone = true; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, up]);

  async function pair() {
    setFailure(null);
    setBusy(true);
    const ok = await relayPair();
    setBusy(false);
    if (ok) return onUp(true);
    setWaiting(true);
  }
  async function connect() {
    setFailure(null);
    const next = token.trim();
    if (!next) { setFailure("Paste the token shown in the app."); return; }
    setBusy(true);
    const ok = await relayHealthy(next);
    setBusy(false);
    if (!ok) { setFailure(RELAY_NEEDS_TLS ? "Couldn't pair. Update the app, or choose Set up Safari in its menu, then try again." : "Couldn't pair. Open the app and check the token."); onUp(false); return; }
    await saveRelayToken(next);
    onUp(true);
  }
  async function check() { setBusy(true); const ok = await relayHealthy(undefined, true); setBusy(false); onUp(ok); }
  async function disconnect() {
    await import("@/host").then((m) => m.hostRevoke()).catch(() => {});
    await saveRelayToken(""); setToken(""); onUp(false);
  }
  async function restart() {
    setBusy(true);
    try { await (await import("@/linux")).restartLinux(); } catch { setBusy(false); }
  }

  const badge = up === null ? <Spinner className="text-muted-foreground" /> : inUse ? <Badge variant="ok">In use</Badge> : up ? <Badge variant="agent">Connected</Badge> : <Badge variant="muted">Not connected</Badge>;
  const step = "flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-2xs font-medium text-muted-foreground";
  return (
    <Card icon={<Monitor className="size-3.5" />} title="Menu bar app" tag={ranked ? <Badge variant="outline" className="shrink-0 max-[420px]:hidden">Most powerful</Badge> : undefined} badge={badge} on={!!up} onHover={onHover}>
      {!up && <p className="text-xs leading-relaxed text-muted-foreground">Gives your session the full internet from this computer: any website, plus databases and other servers.</p>}
      {up ? (
        <Connected line="Connected to this computer" detail={RELAY_URL} gives={["All session network", "Linux sockets after restart"]}>
          <Button size="sm" variant="ghost" className="h-7 gap-1.5 px-2 text-xs" onClick={() => void check()} disabled={busy}>
            <RefreshCw className={cn("size-3", busy && "animate-spin")} /> Check again
          </Button>
          <Button size="sm" variant="ghost" className="h-7 gap-1.5 px-2 text-xs" title="Save the project and restart Linux with Relay sockets" onClick={() => void restart()} disabled={busy}>
            <RotateCw className="size-3" /> Restart Linux
          </Button>
          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive" onClick={() => void disconnect()}>Disconnect</Button>
        </Connected>
      ) : (
        <>
          {/* The two steps side by side when the card has the room (it is alone, or in a wide dialog). */}
          <ol className="grid gap-x-6 gap-y-3 @xl:grid-cols-2">
            <li className="flex gap-2.5">
              <span className={step}>1</span>
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="text-xs font-medium leading-5">Get the app</p>
                <DownloadButton os={os} onDownload={() => setWaiting(true)} />
                {linux && <p className="text-2xs text-muted-foreground">Make the AppImage executable, then open it.</p>}
              </div>
            </li>
            <li className="flex gap-2.5">
              <span className={step}>2</span>
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="text-xs font-medium leading-5">Open it</p>
                {waiting ? (
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Spinner /> Waiting for the app. It connects by itself.</p>
                ) : (
                  <Button size="sm" variant="outline" className="h-8" disabled={busy} onClick={() => void pair()}>
                    {busy ? <Spinner /> : <PlugZap className="size-3.5" />} Connect
                  </Button>
                )}
              </div>
            </li>
          </ol>
          {byHand ? (
            <Field className="animate-in fade-in slide-in-from-top-1 duration-200">
              <FieldLabel htmlFor="relay-token" className="text-xs">Pairing token</FieldLabel>
              <div className="flex gap-2">
                <Input id="relay-token" type="password" value={token} onChange={(e) => setToken(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void connect(); }} placeholder="Shown in the app" autoComplete="off" spellCheck={false} className="h-8 min-w-0 font-mono text-xs" />
                <Button size="sm" className="h-8 shrink-0" disabled={busy} onClick={() => void connect()}>Pair</Button>
              </div>
            </Field>
          ) : null}
          {failure && <p className="text-xs text-destructive">{failure}</p>}
          <div className="mt-auto flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 pt-1">
            <p className="text-2xs leading-relaxed text-muted-foreground">{RELAY_NEEDS_TLS ? "The first time the app opens, macOS asks for your password so Safari can reach it." : "Your browser asks once to let Noveo reach the app on this device."}</p>
            {!byHand && <Button type="button" variant="link" size="inline" onClick={() => setByHand(true)} className="text-2xs text-muted-foreground underline decoration-border underline-offset-2 hover:text-foreground">Pair with a token instead</Button>}
          </div>
        </>
      )}
    </Card>
  );
}

/** Installing the extension by hand, one way at a time: the one-line installer, a prompt for a coding agent, or the download and its steps. */
function ManualInstall({ firefox, className }: { firefox: boolean; className?: string }) {
  // This browser's build; the other one is a link, for someone setting up a different browser.
  const [mine, other] = firefox ? [["Firefox", EXTENSION.firefox], ["Chrome, Edge, Brave, Arc", EXTENSION.chrome]] : [["Chrome, Edge, Brave, Arc", EXTENSION.chrome], ["Firefox", EXTENSION.firefox]];
  const tab = "h-6 px-2.5 text-xs";
  return (
    <Tabs defaultValue="terminal" className={cn("gap-2.5 animate-in fade-in slide-in-from-top-1 duration-200", className)}>
      <TabsList className="h-8">
        <TabsTrigger value="terminal" className={tab}>Terminal</TabsTrigger>
        <TabsTrigger value="ai" className={tab}>With AI</TabsTrigger>
        <TabsTrigger value="hand" className={tab}>By hand</TabsTrigger>
      </TabsList>
      <TabsContent value="terminal" className="space-y-1.5">
        <CopyLine text={installCommand(firefox)} />
        <p className="text-xs text-muted-foreground">It downloads the extension and opens your browser's extensions page.</p>
      </TabsContent>
      <TabsContent value="ai" className="space-y-2">
        <p className="text-xs text-muted-foreground">Copy a prompt for Claude Code, Codex or another coding agent, and it walks you through it.</p>
        <CopyButton text={aiPrompt(firefox)} done="Copied">
          <Sparkles className="size-3.5" /> Copy the prompt
        </CopyButton>
      </TabsContent>
      <TabsContent value="hand" className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <Button asChild size="sm" className="h-8"><a href={mine[1]} download><ArrowDownToLine className="size-3.5" /> {mine[0]}</a></Button>
          <a href={other[1]} download className="text-xs text-muted-foreground underline decoration-border underline-offset-2 hover:text-foreground">{other[0]}</a>
        </div>
        <ol className="list-decimal space-y-0.5 pl-4 text-xs leading-relaxed text-muted-foreground">
          {firefox ? (<>
            <li>Open <code className="font-mono text-foreground">about:debugging#/runtime/this-firefox</code>.</li>
            <li>Load Temporary Add-on, and pick the .zip. It stays until Firefox restarts.</li>
          </>) : (<>
            <li>Unzip it, open <code className="font-mono text-foreground">chrome://extensions</code> and turn on Developer mode.</li>
            <li>Load unpacked, and pick the unzipped folder.</li>
          </>)}
          <li>Reload Noveo.</li>
        </ol>
      </TabsContent>
    </Tabs>
  );
}

/** The desktop app's download: this computer's system on the button, the others in its menu. */
function DownloadButton({ os, onDownload }: { os: Os; onDownload?: () => void }) {
  const Logo = OS_LOGO[os];
  return (
    <div className="inline-flex">
      <Button asChild size="sm" className="h-8 rounded-r-none">
        <a href={DOWNLOADS[os]} target="_blank" rel="noopener" onClick={onDownload}><Logo weight="fill" className="size-3.5" /> Download for {OS_LABEL[os]}</a>
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" className="h-8 rounded-l-none border-l border-primary-foreground/20 px-2" aria-label="Other systems">
            <ChevronDown className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-40">
          {(Object.keys(OS_LABEL) as Os[]).map((o) => {
            const L = OS_LOGO[o];
            return (
              <DropdownMenuItem key={o} asChild>
                <a href={DOWNLOADS[o]} target="_blank" rel="noopener" onClick={onDownload}><L weight="fill" className="size-4" /> {OS_LABEL[o]}{o === os && <Check className="ml-auto size-3.5 text-muted-foreground" />}</a>
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** A command to copy, in a mono box with a copy button. */
export function CopyLine({ label, text }: { label?: string; text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="min-w-0">
      {label && <p className="mb-1 text-xs text-muted-foreground">{label}</p>}
      <div className="flex items-center gap-1 rounded-lg border bg-surface py-1 pr-1 pl-2.5">
        <code className="min-w-0 flex-1 truncate font-mono text-2xs text-foreground" title={text}>{text}</code>
        <Button size="icon" variant="ghost" className="size-7 shrink-0" aria-label="Copy the command" onClick={() => void navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); })}>
          {copied ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
        </Button>
      </div>
    </div>
  );
}

/** A button that copies `text`, and says `done` for a moment. */
function CopyButton({ text, done, children }: { text: string; done: string; children: React.ReactNode }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button size="sm" variant="outline" className="h-8" onClick={() => void navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2400); })}>
      {copied ? <><Check className="size-3.5 text-ok" /> {done}</> : children}
    </Button>
  );
}

/**
 * The picture (networkScene.ts): loaded when it shows, gone when it goes. Nothing without WebGL.
 * `over`, `under`: how strongly each way runs; `connected`: the wall gone and every stream landing.
 */
export function NetworkPicture({ open, className, over = 1, under = 1, connected = false, children }: { open: boolean; className?: string; over?: number; under?: number; connected?: boolean; children?: React.ReactNode }) {
  const scene = useRef<import("./networkScene").NetworkScene | null>(null);
  // The latest, for the scene when it loads.
  const routes = useRef([over, under]);
  const through = useRef(connected);
  useEffect(() => {
    routes.current = [over, under];
    scene.current?.setRoutes(over, under);
  }, [over, under]);
  useEffect(() => {
    through.current = connected;
    scene.current?.setConnected(connected);
  }, [connected]);
  const box = useRef<HTMLDivElement>(null);
  const { resolved } = useTheme();
  useEffect(() => {
    if (!open || !box.current) return;
    let gone = false;
    const el = box.current;
    void import("./networkScene").then(({ createNetworkScene }) => {
      if (gone || !el.isConnected) return;
      const css = getComputedStyle(document.documentElement);
      const v = (k: string) => css.getPropertyValue(k).trim();
      try {
        scene.current = createNetworkScene(el, {
          over: routes.current[0], under: routes.current[1], connected: through.current,
          still: matchMedia("(prefers-reduced-motion: reduce)").matches,
          dark: resolved === "dark",
          fg: v("--foreground"), accent: v("--agent"), danger: v("--destructive"),
        });
      } catch (e) { console.warn("[network] no picture without WebGL", e); }
    });
    return () => { gone = true; scene.current?.dispose(); scene.current = null; };
  }, [open, resolved]);
  return (
    <div className={cn("relative", className)}>
      <div ref={box} aria-hidden className="absolute inset-0" />
      {children}
    </div>
  );
}
