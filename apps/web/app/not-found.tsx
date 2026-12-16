// Any address with no page (vinext renders this inside the root layout, with a 404): the way
// home, and the three places most visitors were after.
import Blocks from "lucide-react/icons/blocks";
import Bot from "lucide-react/icons/bot";
import SquareTerminal from "lucide-react/icons/square-terminal";
import { Button } from "@/components/ui/button";
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item";
import { ErrorPage } from "@/components/errors/ErrorPage";

export const metadata = { title: "Page not found · Noveo", robots: { index: false } };

const PLACES = [
  { href: "/app", icon: SquareTerminal, title: "Start building", text: "In this tab, no sign-up" },
  { href: "/plugins", icon: Blocks, title: "Plugins", text: "Built for WordPress" },
  { href: "/agents", icon: Bot, title: "Agents", text: "ChatGPT, Codex, Claude" },
];

export default function NotFound() {
  return (
    <ErrorPage
      code="404"
      mood="calm"
      title="This page isn't here"
      actions={<Button asChild><a href="/">Go home</a></Button>}
      more={
        <ItemGroup className="grid gap-2 text-left sm:grid-cols-3">
          {PLACES.map((p) => (
            <Item key={p.href} variant="outline" size="sm" asChild>
              <a href={p.href} aria-label={p.title}>
                <ItemMedia variant="icon"><p.icon aria-hidden /></ItemMedia>
                <ItemContent>
                  <ItemTitle>{p.title}</ItemTitle>
                  <ItemDescription>{p.text}</ItemDescription>
                </ItemContent>
              </a>
            </Item>
          ))}
        </ItemGroup>
      }
    >
      The link may be old, or the address has a typo.
    </ErrorPage>
  );
}
