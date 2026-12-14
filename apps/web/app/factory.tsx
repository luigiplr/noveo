"use client";
// The factory itself, on the client only: none of it can run on a server. The SSR build
// never sees the import (import.meta.env.SSR is replaced and the branch dropped), so the
// Worker doesn't carry the factory's megabytes of client code.
import dynamic from "next/dynamic";

export const Factory = dynamic(
  () => (import.meta.env.SSR ? Promise.resolve({ default: () => null }) : import("../src/root")),
  { ssr: false, loading: () => null },
);
