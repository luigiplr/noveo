// Which part of the Service Worker answers a request, on Workbox's Router (sw/preview-sw.js).
//
// Routes are tried in the order they're added, for the request's method; the first match
// answers. A request nothing matches (another origin, Vite's dev files, the landing page) goes
// to the network untouched, as if there were no Service Worker. The one other origin with a
// route is the asset host's /assets/ (its big Wasm, sw/images-sw.js).

import { Route, Router } from "workbox-routing";
import { INSTANT, METRO_ROOT, PREFIX, under } from "./bridge-sw.js";
import { isPreviewCors } from "./cors-sw.js";
import { harnessPart } from "./harness-sw.js";
import { shellFile, shellPage, shellShare } from "./shell-sw.js";

/** Every method a page's fetch can send that the preview's dev server might answer. */
const ANY = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
const READ = ["GET", "HEAD"];

/** unkernel's Wasm and fx's, kept by URL (sw/preview-sw.js). */
const isImage = (url) => /\/unkernel\.wasm$|\/fx-(core|term)\.wasm$/.test(url.pathname);

/**
 * A Router over `handlers`, one per route name below: a Workbox handler (a strategy, or a
 * function given { url, request, event }). `assets` is the asset host's origin ("" in dev).
 */
export function createRouter(handlers, assets = "") {
  const router = new Router();
  const add = (name, match, methods = ["GET"]) => {
    for (const method of methods) router.registerRoute(new Route((o) => o.sameOrigin && match(o), handlers[name], method));
  };
  // The preview's own calls to other sites (sw/cors-sw.js): the only cross-origin route.
  for (const method of ANY) router.registerRoute(new Route(({ url, event }) => isPreviewCors(event, url), handlers.previewCors, method));
  add("preview", ({ url }) => under(url, PREFIX), ANY);
  add("instant", ({ url }) => under(url, INSTANT), ANY);
  // A root path asked for by a page (not a navigation): Metro's, when the page is the preview.
  add("previewRoot", ({ url, request, event }) => !!event?.clientId && request.mode !== "navigate" && METRO_ROOT.test(url.pathname), ANY);
  add("disk", ({ url }) => url.pathname.startsWith("/unk/"), READ);
  add("image", ({ url }) => isImage(url));
  add("harnessPart", ({ url, request }) => harnessPart(request, url));
  add("shellShare", ({ url, request }) => shellShare(request, url), ["POST"]);
  add("shellFile", ({ url, request }) => shellFile(request, url));
  add("shellPage", ({ url, request }) => shellPage(request, url));
  if (assets) router.registerRoute(new Route(({ url, request }) => url.origin === assets && url.pathname.startsWith("/assets/") && !request.headers.has("range"), handlers.largeFile, "GET"));
  return router;
}
