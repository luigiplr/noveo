// The page /app shows a phone or tablet (DesktopGate.tsx decides when): Noveo is made for a
// computer, over a picture of a phone growing into a desktop (desktopScene.ts), with a way to
// send the link over and a way through.
import { useEffect, useRef, useState } from "react";
import Monitor from "lucide-react/icons/monitor";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/ui/theme";
import { Mark } from "./Mark";
import { Wordmark } from "./Wordmark";

export default function GatePage({ onContinue }: { onContinue: () => void }) {
  const [sent, setSent] = useState(false);
  const url = `${location.origin}/app`;
  const send = async () => {
    try {
      // The share sheet reaches the visitor's own computer (AirDrop, a message to themselves).
      if (navigator.share) await navigator.share({ title: "Noveo", url });
      else { await navigator.clipboard.writeText(url); setSent(true); }
    } catch {} // dismissed, or no clipboard: nothing to say
  };
  return (
    <main className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-background px-6 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] text-foreground">
      <a href="/" className="flex items-center gap-2 self-start text-ui font-medium">
        <Mark className="size-5" />
        <Wordmark />
      </a>
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center gap-6 py-6 text-center">
        <DesktopPicture />
        <div className="space-y-2">
          <h1 className="text-[22px] font-semibold tracking-tight text-balance">Noveo is made for a computer</h1>
          <p className="text-sm text-balance text-muted-foreground">
            It runs Linux, a dev server and an editor in one tab. Open it on a desktop or laptop in an up-to-date Chrome.
          </p>
        </div>
        <div className="flex w-full flex-col gap-2">
          <Button size="lg" onClick={send}>{sent ? "Link copied" : "Send the link to my computer"}</Button>
          <Button size="lg" variant="ghost" onClick={onContinue}>Continue anyway</Button>
        </div>
      </div>
    </main>
  );
}

/** The phone-to-desktop points, loaded with the gate; a plain monitor icon without WebGL. */
function DesktopPicture() {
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
      scene = createDesktopScene(el, { still: matchMedia("(prefers-reduced-motion: reduce)").matches, dark: resolved === "dark", fg: v("--foreground"), agent: v("--agent") });
    }).catch((e: unknown) => {
      console.warn("[gate] no picture without WebGL", e);
      if (!gone) setFailed(true);
    });
    return () => { gone = true; scene?.dispose(); };
  }, [resolved]);
  return (
    <div ref={box} aria-hidden className="relative grid aspect-[4/3] w-full max-w-[320px] place-items-center">
      {failed && <Monitor className="size-16 text-muted-foreground" strokeWidth={1.25} />}
    </div>
  );
}
