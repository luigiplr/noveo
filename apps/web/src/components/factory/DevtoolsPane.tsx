// The preview's DevTools, always in a window of their own (src/ui/devtools.ts connects them).
import { useEffect, useRef, useState } from "react";
import { connectDevtools, devtoolsAvailable, frontendUrl } from "@/ui/devtools";
import { paneHost, usePopouts } from "@/ui/popout";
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
