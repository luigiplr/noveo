// The page in front of the app for a visitor it wouldn't work for (DesktopGate.tsx decides when
// and why): what's wrong and what to do about it, over a picture of a desktop (desktopScene.ts).
import { useEffect, useRef, useState } from "react";
import Monitor from "lucide-react/icons/monitor";
import { isChromium, type Trouble } from "@/browserSupport";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/ui/theme";
import { Mark } from "./Mark";
import { Wordmark } from "./Wordmark";

type Why = Trouble | "phone";
const CHROME = "https://www.google.com/chrome/";

const words = (why: Why, old: boolean): [title: string, text: string] =>
  why === "phone" ? ["Noveo is made for a computer", "It runs Linux, a dev server and an editor in one tab. Open it on a desktop or laptop in an up-to-date Chrome."]
  : why === "storage" ? ["Noveo can’t save your work here", "This window won’t let sites keep files. It may be private, or blocking site data. Open Noveo in a normal window instead."]
  : old ? ["Your browser needs an update", "Noveo runs Linux in this tab, and this version can’t do that. Update your browser, then try again."]
  : ["This browser can’t run Noveo", "It runs Linux, a dev server and an editor in one tab, and this browser is missing a part it needs. An up-to-date Chrome or Edge has it."];

export default function GatePage({ why, onContinue }: { why: Why; onContinue?: () => void }) {
  const [copied, setCopied] = useState(false);
  const old = why === "browser" && isChromium(navigator.userAgent);
  const [title, text] = words(why, old);
  // An invite keeps its code, which is in the address's fragment.
  const url = location.pathname.startsWith("/join") ? location.href : `${location.origin}/app`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); } catch {} // no clipboard: nothing to say
  };
  const send = async () => {
    // The share sheet reaches the visitor's own computer (AirDrop, a message to themselves).
    if (!navigator.share) return copy();
    try { await navigator.share({ title: "Noveo", url }); } catch {} // dismissed
  };
  return (
    <main className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-background px-6 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] text-foreground">
      <a href="/" className="flex items-center gap-2 self-start text-ui font-medium">
        <Mark className="size-5" />
        <Wordmark />
      </a>
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center gap-6 py-6 text-center">
        <DesktopPicture settled={why !== "phone"} />
        <div className="space-y-2">
          <h1 className="text-[22px] font-semibold tracking-tight text-balance">{title}</h1>
          <p className="text-sm text-balance text-muted-foreground">{text}</p>
        </div>
        <div className="flex w-full flex-col gap-2">
          {why === "phone" ? <Button size="lg" onClick={send}>{copied ? "Link copied" : "Send the link to my computer"}</Button>
            : why === "browser" && !old ? <Button size="lg" asChild><a href={CHROME} target="_blank" rel="noreferrer">Get Chrome</a></Button>
            : why === "browser" ? <Button size="lg" onClick={() => location.reload()}>Try again</Button>
            : null}
          {why !== "phone" && <Button size="lg" variant={why === "storage" ? "default" : "ghost"} onClick={copy}>{copied ? "Link copied" : "Copy the link"}</Button>}
          {onContinue && <Button size="lg" variant="ghost" onClick={onContinue}>Continue anyway</Button>}
        </div>
      </div>
    </main>
  );
}

/** The phone-to-desktop points, loaded with the gate, or `settled` on the desktop; a plain monitor icon without WebGL. */
function DesktopPicture({ settled }: { settled: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const { resolved } = useTheme();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let gone = false, scene: { dispose(): void } | null = null;
    import("./desktopScene").then(({ createDesktopScene }) => {
      if (gone || !el.isConnected) return;
      const css = getComputedStyle(document.documentElement);
      const v = (k: string) => css.getPropertyValue(k).trim();
      scene = createDesktopScene(el, { still: settled || matchMedia("(prefers-reduced-motion: reduce)").matches, dark: resolved === "dark", fg: v("--foreground"), agent: v("--agent") });
    }).catch((e: unknown) => {
      console.warn("[gate] no picture without WebGL", e);
      if (!gone) setFailed(true);
    });
    return () => { gone = true; scene?.dispose(); };
  }, [resolved, settled]);
  return (
    <div ref={box} aria-hidden className="relative grid aspect-[4/3] w-full max-w-[320px] place-items-center">
      {failed && <Monitor className="size-16 text-muted-foreground" strokeWidth={1.25} />}
    </div>
  );
}
