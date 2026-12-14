// The preview's DevTools, always in a window of their own (src/ui/devtools.ts connects them).
import { useEffect, useRef, useState } from "react";
import { Bug } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { connectDevtools, devtoolsAvailable, frontendUrl } from "@/ui/devtools";
import { bringBack, paneHost, popOut, usePopouts } from "@/ui/popout";
import { PopoutSlot } from "./PopoutPane";

const previewFrame = () => paneHost("preview")?.querySelector<HTMLIFrameElement>("iframe#preview") ?? null;

/** Mounted once in the app; the window opens with the button below. */
export function DevtoolsWindow() {
  const open = usePopouts().has("devtools");
  return <PopoutSlot id="devtools" windowOnly>{open && <DevtoolsPane />}</PopoutSlot>;
}

function DevtoolsPane() {
  const frame = useRef<HTMLIFrameElement>(null);
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => void devtoolsAvailable().then(setOk), []);
  useEffect(() => (ok && frame.current ? connectDevtools(frame.current, previewFrame) : undefined), [ok]);
  if (ok === false) {
    return (
      <div className="grid size-full place-items-center p-6 text-center">
        <div>
          <p className="text-ui font-medium">DevTools aren't installed</p>
          <p className="mt-1 font-mono text-xs text-muted-foreground">pnpm add -D chii@1.15.5 chobitsu@1.8.6</p>
        </div>
      </div>
    );
  }
  // oxlint-disable-next-line react/iframe-missing-sandbox -- the devtools frontend needs same-origin access to the preview
  return ok ? <iframe ref={frame} src={frontendUrl()} title="DevTools" className="absolute inset-0 size-full border-0" /> : null;
}

/** The preview toolbar's DevTools button: opens their window, or closes it. */
export function DevtoolsButton() {
  const open = usePopouts().has("devtools");
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={open ? "size-7 bg-accent text-foreground" : "size-7 text-muted-foreground hover:text-foreground"}
          onClick={() => (open ? bringBack("devtools") : void popOut("devtools"))}
          aria-label="DevTools"
          aria-pressed={open}
        >
          <Bug className="size-3.5" strokeWidth={1.75} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{open ? "Close DevTools" : "DevTools"}</TooltipContent>
    </Tooltip>
  );
}
