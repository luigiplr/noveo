// The factory's page shell. Everything the factory runs (unkernel, libfx, esbuild-wasm,
// Monaco, xterm) is browser-only: app/page.tsx loads it on the client alone.
import type { ReactNode } from "react";
import "../src/style.css";

export const metadata = {
  title: "v0id",
  description: "Describe a small app; an agent builds it as a Next.js project on Linux running in this tab.",
};

// The empty-set mark, monochrome, following the system's light or dark.
const ICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64' fill='none' stroke-width='6' stroke-linecap='round'%3E%3Cstyle%3E*%7Bstroke:%2318191c%7D@media (prefers-color-scheme:dark)%7B*%7Bstroke:%23f2f4f7%7D%7D%3C/style%3E%3Ccircle cx='32' cy='32' r='17'/%3E%3Cpath d='M47.5 8.5 16.5 55.5'/%3E%3C/svg%3E";

// The theme before first paint, so a dark system never flashes white.
const THEME = `try{var m=localStorage.getItem("factory.theme")||"system";if(m==="dark"||(m==="system"&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="icon" href={ICON} />
        <script dangerouslySetInnerHTML={{ __html: THEME }} />
      </head>
      <body>
        <div id="root">{children}</div>
      </body>
    </html>
  );
}
