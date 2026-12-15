// The preview toolbar's live sites: the page you're on, opened on any site the project is
// published to (same path), each with its environment. Shown once something is live.
import Globe from "lucide-react/icons/globe";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ENV_LABEL, liveOf } from "@/deploy/sites";
import { useProjectSites } from "@/deploy/useSites";
import { useFactory } from "@/ui/factory";

export function LiveButton() {
  const projectId = useFactory((s) => s.projectId);
  const path = useFactory((s) => s.framePath);
  const live = (useProjectSites(projectId).sites ?? []).filter((s) => liveOf(s) && liveOf(s)!.url.startsWith("https://"));
  if (!live.length) return null;
  const on = (url: string) => url.replace(/\/+$/, "") + (path.startsWith("/") ? path : `/${path}`);
  return (
    <DropdownMenu modal={false}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="size-7 text-muted-foreground hover:text-foreground" aria-label="Open this page live">
              <Globe className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Open this page live</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="text-2xs font-normal text-muted-foreground">Open {path} on</DropdownMenuLabel>
        {live.map((s) => {
          const url = liveOf(s)!.url;
          return (
            <DropdownMenuItem key={s.id} asChild className="gap-2 text-ui">
              <a href={on(url)} target="_blank" rel="noreferrer">
                <span className="min-w-0 flex-1 truncate font-mono text-xs">{url.replace(/^https:\/\//, "")}</span>
                <span className="shrink-0 text-2xs text-muted-foreground">{ENV_LABEL[s.env]}</span>
              </a>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
