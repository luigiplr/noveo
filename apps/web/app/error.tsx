"use client";
// A page that threw while rendering, inside the root layout. reset() renders it again.
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ErrorPage } from "@/components/errors/ErrorPage";
import { isMissingChunk, reloadForMissingChunk } from "@/ui/chunkReload";
import { UpdatingPage } from "@/components/errors/UpdatingPage";

export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // A chunk that didn't load (src/ui/chunkReload.ts): reload, with a quiet wait, rather than show this.
  const [reloading, setReloading] = useState(() => isMissingChunk(error));
  useEffect(() => {
    if (reloadForMissingChunk(error)) return;
    // oxlint-disable-next-line react/set-state-in-effect -- whether reloads are left is in sessionStorage, which the server render can't read
    setReloading(false);
    console.error("[error page]", error);
  }, [error]);
  if (reloading) return <UpdatingPage />;
  return (
    <>
      <title>Something went wrong · Noveo</title>
      <ErrorPage
        code="500"
        mood="broken"
        title="Something went wrong"
        actions={<>
          <Button onClick={reset}>Try again</Button>
          <Button variant="outline" asChild><a href="/">Go home</a></Button>
        </>}
      >
        This page hit an error. Your projects are still saved in this browser.
      </ErrorPage>
    </>
  );
}
