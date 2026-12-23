// The factory's page shell. Everything the factory runs (unkernel, libfx, esbuild-wasm,
// Monaco, xterm) is browser-only: app/page.tsx loads it on the client alone.
import type { ReactNode } from "react";
import "../src/style.css";
import { KEYWORDS } from "@/seo";
import { PostHogAnalytics } from "@/PostHogAnalytics";

const DESCRIPTION = "Build Next.js apps and WordPress sites with AI, privately, in your browser. No sign-up. Use your own model.";

// The share card is app/opengraph-image.png (+ .alt.txt), made by `pnpm og`; vinext adds its
// og:image tags, and the twitter:* tags inherit from openGraph.
export const metadata = {
  metadataBase: new URL("https://noveo.dev"),
  title: "Noveo: Build apps with AI in your browser",
  description: DESCRIPTION,
  applicationName: "Noveo",
  keywords: KEYWORDS,
  authors: [{ name: "Noveo", url: "https://github.com/luigiplr/noveo" }],
  creator: "Noveo",
  publisher: "Noveo",
  category: "technology",
  // Large image previews and full-length snippets in search results and answer engines.
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1, "max-video-preview": -1 } },
  // Crawlable icons for search results (they can't read the data: icon below) and home screens.
  icons: { icon: [{ url: "/noveo-mark.svg", type: "image/svg+xml" }, { url: "/noveo-mark.png", sizes: "192x192", type: "image/png" }], apple: "/noveo-mark.png" },
  appleWebApp: { title: "Noveo" },
  formatDetection: { telephone: false },
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: "Noveo",
    url: "/",
    title: "Noveo: Build apps with AI in your browser",
    description: DESCRIPTION,
    locale: "en_US",
  },
  twitter: { card: "summary_large_image" },
};

// On a phone: content under the notch (the top bar pads itself by the safe area), and the
// keyboard shrinks the page so the composer stays above it.
export const viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", interactiveWidget: "resizes-content", themeColor: "#0c0d0f", colorScheme: "dark light" };

// The Arch mark (apps/relay/src-tauri/icons/trayTemplate.svg), monochrome, following the system's light or dark.
const ICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Cstyle%3Epath%7Bstroke:%2318191c%7Dcircle%7Bfill:%2318191c%7D@media (prefers-color-scheme:dark)%7Bpath%7Bstroke:%23f2f4f7%7Dcircle%7Bfill:%23f2f4f7%7D%7D%3C/style%3E%3Cg transform='translate(-2 -1)'%3E%3Cpath d='M14 52V30a14 14 0 0 1 28 0v22' fill='none' stroke-width='6' stroke-linecap='round'/%3E%3Ccircle cx='52' cy='16' r='5'/%3E%3C/g%3E%3C/svg%3E";

// The theme before first paint (dark unless the visitor picked another), so nothing flashes white.
const THEME = `try{var m=localStorage.getItem("factory.theme")||"dark";if(m==="dark"||(m==="system"&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")}catch(e){}`;

// The welcome before first paint (src/components/factory/Welcome.tsx): a first visit, or
// ?intro=1, hides the app until the welcome is dismissed. ?intro=0 and automated browsers
// (the smoke and ui scripts) never see it. An invite link (/join) always covers it: the invite
// (InviteWelcome.tsx) is shown instead, first visit or not.
// Only on the app itself (/app): the landing page, Terms and Privacy show at once and download nothing.
const INTRO = `try{if((location.pathname==="/app"||location.pathname.indexOf("/app/")===0||location.pathname.indexOf("/join")===0)){var q=new URLSearchParams(location.search).get("intro");if(q==="1"||/[#&]join=/.test(location.hash)||location.pathname.indexOf("/join")===0||(q!=="0"&&!navigator.webdriver&&!localStorage.getItem("v0id.introSeen")))document.documentElement.dataset.intro="on"}}catch(e){}`;
// The Linux disk, as early as possible (sw/disk-sw.js): register the Service Worker
// before React loads and ask it to start downloading the boot set, so a first visit fetches
// Linux while the welcome is open. src/ui/factory.ts registers the same script again later.
// window.__diskWarm holds the latest progress ({ done, total, bytes, totalBytes, state }).
// Not on a phone or tablet that hasn't gone past /app's gate (DesktopGate.tsx): it may leave.
// Nor in a browser without JSPI, which that gate stops.
const DISK_WARM = `try{var sw=navigator.serviceWorker;if(sw&&WebAssembly.Suspending&&(location.pathname==="/app"||location.pathname.indexOf("/app/")===0)&&!(location.pathname==="/app"&&matchMedia("(hover: none) and (pointer: coarse)").matches&&!navigator.webdriver&&!localStorage.getItem("noveo.phoneOk"))){sw.addEventListener("message",function(e){if(e.data&&e.data.type==="disk-warm")window.__diskWarm=e.data});sw.register("/preview-sw.js",{scope:"/"}).then(function(){return sw.ready}).then(function(r){r.active&&r.active.postMessage({type:"disk-warm"})}).catch(function(){})}}catch(e){}`;
const INTRO_CSS = `html[data-intro="on"] #root{opacity:0;visibility:hidden}html[data-intro="leaving"] #root{animation:v0id-app-in .56s cubic-bezier(.2,.7,.2,1) both}@keyframes v0id-app-in{from{opacity:0;transform:scale(.985)}to{opacity:1;transform:none}}@media (prefers-reduced-motion:reduce){html[data-intro="leaving"] #root{animation:none}}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="icon" href={ICON} />
        {/* Installable as an app (public/manifest.webmanifest); it opens /app. */}
        <link rel="manifest" href="/manifest.webmanifest" />
        <script dangerouslySetInnerHTML={{ __html: THEME }} />
        <script dangerouslySetInnerHTML={{ __html: INTRO }} />
        <script dangerouslySetInnerHTML={{ __html: DISK_WARM }} />
        <style dangerouslySetInnerHTML={{ __html: INTRO_CSS }} />
      </head>
      <body>
        <div id="root">{children}</div>
        <PostHogAnalytics />
      </body>
    </html>
  );
}
