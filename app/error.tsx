"use client";
// A page that threw while rendering, inside the root layout. reset() renders it again.
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { ErrorPage } from "@/components/errors/ErrorPage";

export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error("[error page]", error); }, [error]);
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
