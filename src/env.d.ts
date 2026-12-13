/// <reference types="vite/client" />
/** True when the dev server was started with APERTURE_URL (see vite.config.ts). */
declare const __APERTURE__: boolean;

declare module "libcurl.js";
declare module "libcurl.js/libcurl.wasm?url" { const url: string; export default url; }
