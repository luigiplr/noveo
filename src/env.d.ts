/// <reference types="vite/client" />
/** True when the dev server was started with APERTURE_URL (see vite.config.ts). */
/** The port the dev server listens on behind portless (its PORT), for the extension sandbox's second origin; empty in builds. */
declare const __DEV_PORT__: string;
declare const __APERTURE__: boolean;
/** Under `pnpm dev` with APERTURE_URL, its host (aperture.<tailnet>.ts.net); empty otherwise. */
declare const __APERTURE_HOST__: string;

declare module "libcurl.js";
declare module "libcurl.js/libcurl.wasm?url" { const url: string; export default url; }
