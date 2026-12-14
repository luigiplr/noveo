// Provider marks, as SVG path data in a 24×24 box: Vercel, Cloudflare, Railway, WordPress and
// Cloudflare Workers from the simple-icons package (CC0 1.0; the marks are their owners'
// trademarks, shown only to name the provider). Only these five SVG files are bundled. The archive mark is ours.
import cloudflareSvg from "simple-icons/icons/cloudflare.svg?raw";
import railwaySvg from "simple-icons/icons/railway.svg?raw";
import vercelSvg from "simple-icons/icons/vercel.svg?raw";
import wordpressSvg from "simple-icons/icons/wordpress.svg?raw";
import workersSvg from "simple-icons/icons/cloudflareworkers.svg?raw";
import type { BuiltinProviderId } from "./types";

const pathOf = (svg: string) => svg.match(/ d="([^"]+)"/)?.[1] ?? "";

export const LOGO_PATHS: Record<BuiltinProviderId, string> = {
  vercel: pathOf(vercelSvg),
  cloudflare: pathOf(cloudflareSvg),
  railway: pathOf(railwaySvg),
  // Noveo's Arch (src/components/factory/Mark.tsx) as a filled shape: the n, and its dot.
  noveo: "M4 21V11.5a6.5 6.5 0 0 1 13 0V21h-2.75v-9.5a3.75 3.75 0 0 0-7.5 0V21zM20 2.75a2.25 2.25 0 1 1 0 4.5a2.25 2.25 0 0 1 0-4.5z",
  // A box with a lid and a down arrow cut out (evenodd).
  zip: "M3 3h18v5H3zM4 9h16v12H4zM10.75 11.5h2.5v4.25h2.25L12 19.25l-3.5-3.5h2.25z",
  "wp-live": pathOf(wordpressSvg),
  "wp-zip": "M3 3h18v5H3zM4 9h16v12H4zM10.75 11.5h2.5v4.25h2.25L12 19.25l-3.5-3.5h2.25z",
};

/** The Noveo mark's dot, by itself: drawn in the accent blue wherever the mark is (launchField.ts). */
export const NOVEO_DOT = "M20 2.75a2.25 2.25 0 1 1 0 4.5a2.25 2.25 0 0 1 0-4.5z";

/** Cloudflare Workers' mark: wrangler, Workers' command-line tool, has none of its own in simple-icons. */
export const WORKERS_PATH = pathOf(workersSvg);

/** Paths drawn as strokes (the success and failure marks), in the same 24×24 box. */
export const CHECK_PATH = "M4.5 12.75l4.75 4.75L19.5 7";
export const CROSS_PATH = "M6.5 6.5l11 11M17.5 6.5l-11 11";
