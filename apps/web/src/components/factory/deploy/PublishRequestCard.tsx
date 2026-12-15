// The agent asks to publish: a card above the composer, like an extension's key request. The
// publish tool (src/tools/publish.ts) waits for Publish or Not now (src/deploy/approvals.ts).
import Rocket from "lucide-react/icons/rocket";
import Upload from "lucide-react/icons/upload";
import { Button } from "@/components/ui/button";
import { answerPublish, OPEN_PUBLISH_EVENT, usePublishRequest } from "@/deploy/approvals";
import { targetOf } from "@/deploy/targets";
import { ENV_LABEL } from "@/deploy/sites";
import { cn } from "@/ui/utils";
import { Logo } from "./Logo";

export function PublishRequestCard() {
  const req = usePublishRequest();
  if (!req) return null;
  const t = targetOf(req.target);

  if (req.kind === "setup") {
    return (
      <Card label={`Set up ${t.label}`} target={req.target}
        title={`Publish ${req.projectName} to ${t.label}?`}
        line={`${t.label} needs setting up first: ${req.reason}.`}>
        <Button variant="ghost" size="sm" onClick={() => answerPublish(req.id, "decline")}>Not now</Button>
        <Button size="sm" onClick={() => { answerPublish(req.id, "publish"); window.dispatchEvent(new CustomEvent(OPEN_PUBLISH_EVENT)); }}>Open Publish</Button>
      </Card>
    );
  }

  const live = t.liveSite;
  const n = req.pick?.length ?? 0;
  const prod = req.env === "production";
  const envName = req.env ? ENV_LABEL[req.env] : null;
  return (
    <Card label="The agent asks to publish" target={req.target} warn={prod}
      title={live ? `Push ${n} folder${n === 1 ? "" : "s"} to ${req.host}?` : req.promote ? `Promote ${req.promote} to production?` : `${req.update ? "Update" : "Publish"} ${envName ? envName.toLowerCase() : req.projectName}${envName ? "" : ` on ${t.label}`}?`}
      line={live ? "Each folder replaces the live copy, which your site keeps first. Posts and settings stay as they are." : prod ? `Visitors to ${req.host} see it right away.` : `${req.host}, on ${t.label}`}>
      {live && req.pick && (
        <ul className="mr-auto min-w-0 basis-full space-y-0.5 pb-1 font-mono text-2xs text-muted-foreground">
          {req.pick.map((f) => <li key={f} className="truncate">{f}</li>)}
        </ul>
      )}
      <Button variant="ghost" size="sm" onClick={() => answerPublish(req.id, "decline")}>Not now</Button>
      <Button size="sm" autoFocus={!prod} onClick={() => answerPublish(req.id, "publish")}>
        {live ? <Upload className="size-3.5" /> : <Rocket className="size-3.5" />}
        {live ? "Push" : req.promote ? "Promote" : prod ? "Publish to production" : req.update ? "Update" : "Publish"}
      </Button>
    </Card>
  );
}

function Card({ label, target, title, line, warn, children }: { label: string; target: string; title: string; line: string; warn?: boolean; children: React.ReactNode }) {
  return (
    <div role="region" aria-label={label} className={cn("mb-2 rounded-2xl border bg-surface px-4 py-3.5 animate-in fade-in slide-in-from-bottom-1 duration-200", warn && "border-warn/50 bg-warn/5")}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-muted"><Logo provider={target} className="size-4" /></span>
        <div className="min-w-0 flex-1 space-y-3">
          <div className="space-y-0.5">
            <p className="text-ui font-medium">{title}</p>
            <p className="text-xs break-words text-muted-foreground">{line}</p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">{children}</div>
        </div>
      </div>
    </div>
  );
}
