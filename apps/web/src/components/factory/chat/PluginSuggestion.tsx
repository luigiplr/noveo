// suggest_plugin in the Chat (src/tools/plugins.ts): the plugin the agent offers, as a card whose
// Install button opens the package's permission screen. Nothing installs from here.
import Check from "lucide-react/icons/check";
import Puzzle from "lucide-react/icons/puzzle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item";
import { openPlugins, useHub, useInstalled } from "@/plugins/ui";

export function PluginSuggestion({ args }: { args: unknown }) {
  const { id = "", reason = "" } = (args ?? {}) as { id?: string; reason?: string };
  const hub = useHub();
  const installed = useInstalled();
  const entry = hub.entries?.find((e) => e.id === id);
  const have = installed?.some((e) => e.id === id);
  const name = entry?.displayName ?? entry?.name ?? id.replace(/^npm:|^git:github\.com\//, "");
  return (
    <Item variant="outline" size="sm" className="my-1.5">
      <ItemMedia variant="icon"><Puzzle /></ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle>
          {name}
          {entry?.reviewed && <Badge variant="ok">Reviewed</Badge>}
        </ItemTitle>
        <ItemDescription>{reason || entry?.description}</ItemDescription>
      </ItemContent>
      <ItemActions>
        {have ? (
          <Button size="sm" variant="ghost" disabled><Check />Installed</Button>
        ) : (
          <Button size="sm" variant="outline" onClick={() => openPlugins({ kind: "package", spec: id, install: true })}>Install</Button>
        )}
      </ItemActions>
    </Item>
  );
}
