// Under a CLI's terminal: what Noveo's tools ask the person while a CLI runs them (src/mcp/noveoServer.ts).
// The same cards sit above fx's composer, but the Chat rests while a CLI is the harness, so
// publish's card and a plugin's key request show here too; nothing in the empty case.
import { PublishRequestCard } from "../deploy/PublishRequestCard";
import { SecretRequestCard } from "../plugins/SecretRequestCard";

export function HarnessRequests() {
  return (
    <div className="shrink-0 border-t px-3 pt-3 pb-1 empty:hidden">
      <PublishRequestCard />
      <SecretRequestCard />
    </div>
  );
}
