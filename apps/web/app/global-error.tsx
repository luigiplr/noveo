"use client";
// An error in the root layout itself. This replaces the layout, so it brings its own <html>,
// the styles and the theme: the inline script for a server render, the effect for a client one.
import { useEffect, useState } from "react";
import "../src/style.css";
import { Button } from "@/components/ui/button";
import { ErrorPage } from "@/components/errors/ErrorPage";
import { isMissingChunk, reloadForMissingChunk } from "@/ui/chunkReload";
import { UpdatingPage } from "@/components/errors/UpdatingPage";

// The same choice as app/layout.tsx's theme script (src/ui/theme.ts keeps it in factory.theme).
function applyTheme() {
  try {
    const m = localStorage.getItem("factory.theme") || "dark";
    const dark = m === "dark" || (m === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
  } catch {}
}

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // A chunk that didn't load (src/ui/chunkReload.ts): reload, with a quiet wait, rather than show this.
  const [reloading, setReloading] = useState(() => isMissingChunk(error));
  useEffect(() => {
    applyTheme();
    if (reloadForMissingChunk(error)) return;
    // oxlint-disable-next-line react/set-state-in-effect -- whether reloads are left is in sessionStorage, which the server render can't read
    setReloading(false);
    console.error("[error page]", error);
  }, [error]);
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <title>Something went wrong · Noveo</title>
        <script dangerouslySetInnerHTML={{ __html: `(${applyTheme.toString()})()` }} />
      </head>
      <body>
        {reloading ? <UpdatingPage /> : <ErrorPage
          code="500"
          mood="broken"
          title="Something went wrong"
          actions={<>
            <Button onClick={reset}>Try again</Button>
            <Button variant="outline" asChild><a href="/">Go home</a></Button>
          </>}
        >
          Noveo hit an error. Your projects are still saved in this browser.
        </ErrorPage>}
      </body>
    </html>
  );
}
