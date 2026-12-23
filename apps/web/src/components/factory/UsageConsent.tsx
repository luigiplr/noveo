// Asks once whether Noveo may record how someone uses the app (src/usage.ts). A small card at the
// bottom (on a phone under the tabs, since the message box is at the bottom there): one line, a link to what it means, Decline and Accept as quiet words. Nothing records
// until Accept; Settings › General changes the answer later (UsageSetting).
import { useEffect, useState, useSyncExternalStore } from "react";
import { Mark } from "@/components/factory/Mark";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { getState } from "@/ui/factory";
import { onUsageChoice, resumeUsage, setPrivateWords, setUsageChoice, usageChoice } from "@/usage";

const useChoice = () => useSyncExternalStore(onUsageChoice, usageChoice, () => null);

export function UsageConsent() {
  const choice = useChoice();
  // Let the app paint first, so the question isn't the first thing anyone sees.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // Names people chose, which no recorded label or counted click may contain (src/usage.ts uiText).
    setPrivateWords(() => {
      const s = getState();
      return [...s.projects.flatMap((p) => [p.name, p.folder ?? ""]), ...s.versions.map((v) => v.label)];
    });
    resumeUsage();
    const t = setTimeout(() => setReady(true), 2500);
    return () => clearTimeout(t);
  }, []);
  if (!ready || choice !== null) return null;
  return (
    <div role="region" aria-label="Usage recording" className="pointer-events-none fixed inset-x-0 bottom-[max(16px,env(safe-area-inset-bottom))] z-50 flex justify-center px-4 max-md:top-[calc(env(safe-area-inset-top)+104px)] max-md:bottom-auto">
      <div className="pointer-events-auto flex max-w-[720px] flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border bg-popover py-3 pr-5 pl-4 text-ui text-popover-foreground shadow-lg motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2">
        <p className="flex min-w-0 flex-1 basis-72 items-center gap-3 text-pretty">
          <Mark className="size-4 shrink-0" color />
          <span>
            <a href="/privacy#in-the-app" target="_blank" rel="noopener" className="underline decoration-muted-foreground/50 underline-offset-4 hover:decoration-foreground">Share how you use Noveo</a>
            , never what you make, so we can fix what breaks.
          </span>
        </p>
        <div className="ml-auto flex items-center gap-2.5">
          <Button variant="quiet" size="inline" onClick={() => setUsageChoice("declined")}>Decline</Button>
          <span aria-hidden className="text-border">/</span>
          <Button variant="quiet" size="inline" onClick={() => setUsageChoice("accepted")}>Accept</Button>
        </div>
      </div>
    </div>
  );
}

/** Settings › General: the same choice, as a switch. */
export function UsageSetting() {
  const on = useChoice() === "accepted";
  return (
    <label className="flex items-start justify-between gap-4">
      <span className="grid gap-0.5">
        <span className="text-ui font-medium">Share how you use Noveo</span>
        <span className="text-ui text-muted-foreground">
          Clicks and errors, with every word masked. Never your code, chat, preview or keys. <a href="/privacy#in-the-app" target="_blank" rel="noopener" className="underline underline-offset-4">How it works</a>
        </span>
      </span>
      <Switch checked={on} onCheckedChange={(v) => setUsageChoice(v ? "accepted" : "declined")} />
    </label>
  );
}
