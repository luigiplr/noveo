// Fetching an image to save in the generated app. Kept free of browser and Linux imports so
// scripts/image-download.test.mjs can prove the hotlink fallback with ordinary Responses.

export const MAX_REMOTE_IMAGE_BYTES = 20 * 2 ** 20;
export const IMAGE_PROXY_PATH = "/preview-image";

/** The session-only, same-origin URL a generated app's plain <img> can use. */
export function imageProxyUrl(url: string): string {
  return `${IMAGE_PROXY_PATH}?url=${encodeURIComponent(new URL(url).href)}`;
}

export type RemoteImage = { bytes: Uint8Array; contentType: string; extension: string };

/** A local extension from the response's actual type, never from an untrusted file name. */
export function remoteImageExtension(contentType: string): string | null {
  const type = contentType.split(";", 1)[0].trim().toLowerCase();
  return ({
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "image/gif": "gif",
    "image/avif": "avif",
    "image/svg+xml": "svg",
  } as Record<string, string>)[type] ?? null;
}

/**
 * Gets an image without cookies or a Referer. A hotlink refusal is an HTTP response, not a
 * fetch error, so netFetch cannot fall back by itself: try the extension/Relay explicitly.
 */
export async function fetchRemoteImage(
  url: string,
  automatic: typeof fetch,
  beyond: typeof fetch,
  signal?: AbortSignal,
  maxBytes = MAX_REMOTE_IMAGE_BYTES,
): Promise<RemoteImage> {
  const target = new URL(url);
  if (target.protocol !== "https:" && target.protocol !== "http:") throw new Error("Only public http(s) images can be downloaded.");
  const init: RequestInit = {
    headers: { accept: "image/avif,image/webp,image/png,image/*,*/*;q=0.8" },
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "follow",
    signal,
  };
  let response = await automatic(target.href, init);
  if (response.status === 401 || response.status === 403) {
    await response.body?.cancel().catch(() => {});
    response = await beyond(target.href, init);
  }
  if (!response.ok) throw new Error(`The image host answered HTTP ${response.status}.`);
  const contentType = response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() ?? "";
  const extension = remoteImageExtension(contentType);
  if (!extension) {
    await response.body?.cancel().catch(() => {});
    throw new Error(`The URL returned ${contentType || "an unknown type"}, not an image.`);
  }
  const tooLarge = () => new Error(`The image is over ${Math.floor(maxBytes / 2 ** 20)} MiB.${maxBytes === MAX_REMOTE_IMAGE_BYTES ? " Use the preview-image proxy for a massive image." : ""}`);
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > maxBytes) {
    await response.body?.cancel().catch(() => {});
    throw tooLarge();
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > maxBytes) throw tooLarge();
  if (!bytes.length) throw new Error("The image host returned an empty file.");
  return { bytes, contentType, extension };
}
