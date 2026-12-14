"use client";
// An error in the root layout itself. This replaces the layout, so it brings its own <html>,
// the styles and the theme: the inline script for a server render, the effect for a client one.
import { useEffect } from "react";
import "../src/style.css";
import { Button } from "@/components/ui/button";
import { ErrorPage } from "@/components/errors/ErrorPage";
import { reloadForMissingChunk } from "@/ui/chunkReload";

// The same choice as app/layout.tsx's theme script (src/ui/theme.ts keeps it in factory.theme).
function applyTheme() {
  try {
    const m = localStorage.getItem("factory.theme") || "dark";
    const dark = m === "dark" || (m === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
  } catch {}
}

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { applyTheme(); if (!reloadForMissingChunk(error)) console.error("[error page]", error); }, [error]);
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <title>Something went wrong · Noveo</title>
        <script dangerouslySetInnerHTML={{ __html: `(${applyTheme.toString()})()` }} />
      </head>
      <body>
        <ErrorPage
          code="500"
          mood="broken"
          title="Something went wrong"
          actions={<>
            <Button onClick={reset}>Try again</Button>
            <Button variant="outline" asChild><a href="/">Go home</a></Button>
          </>}
        >
          Noveo hit an error. Your projects are still saved in this browser.
        </ErrorPage>
      </body>
    </html>
  );
}
