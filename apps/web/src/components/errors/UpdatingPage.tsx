// What the error pages (app/error.tsx, app/global-error.tsx) show while they reload for a chunk
// that didn't load (src/ui/chunkReload.ts): usually a deploy still reaching this edge, so a quiet
// wait reads better than an error that fixes itself a moment later.
import { Spinner } from "@/components/ui/spinner";

export function UpdatingPage() {
  return (
    <div className="flex min-h-dvh items-center justify-center gap-2 bg-background text-ui text-muted-foreground">
      <Spinner />
      Updating Noveo…
    </div>
  );
}
