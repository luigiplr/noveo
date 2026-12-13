// download_image: keep a remote image in the app itself. This avoids broken third-party
// hotlinks in the preview and keeps working when the app is deployed somewhere else.
import type { HostTool } from "./types";
import { APP_DIR, guestExec } from "@/linux";
import { beyondBrowser, blockedLine, BlockedByBrowser, netFetch } from "@/net";
import { slugOf } from "./imageApi";
import { fetchRemoteImage } from "./imageAsset";

export function downloadImageTool(changed: (path: string) => void): HostTool {
  return {
    name: "download_image",
    description: "Downloads a public image URL (up to 20 MiB) into public/images/ and returns the local import to use. Prefer this over hotlinking because the saved image also works after deployment. For a massive image over 20 MiB, use the /preview-image proxy instead. Downloads omit cookies and Referer; if the host refuses a hotlink (401/403), they retry through the visitor's extension or paired Noveo Relay.",
    idempotent: false,
    writes: true,
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "The public http(s) image URL." },
        name: { type: "string", description: "A short file name, such as 'hero mountains'." },
      },
      required: ["url"],
    },
    async execute({ url, name }: { url: string; name?: string }, { signal }) {
      let image;
      try {
        image = await fetchRemoteImage(String(url), netFetch, beyondBrowser, signal);
      } catch (error) {
        if (error instanceof BlockedByBrowser) throw new Error(blockedLine(String(url), error));
        throw error;
      }
      const fromUrl = new URL(String(url)).pathname.split("/").pop()?.replace(/\.[a-z0-9]+$/i, "");
      const path = `public/images/${slugOf(name ?? fromUrl ?? "image")}-${Date.now().toString(36).slice(-4)}.${image.extension}`;
      const written = await guestExec("sh", ["-c", 'mkdir -p "$(dirname "$1")" && cat > "$1"', "sh", `${APP_DIR}/${path}`], { input: image.bytes });
      if (written.exitCode !== 0) throw new Error(`Couldn't save ${path}.`);
      changed(path);
      return `Saved ${path} (${Math.round(image.bytes.length / 1024)} KB). Use this local file, not the remote URL: import img from "@/${path}"; then <Image src={img} alt="…" /> (next/image) or <img src={img.src} alt="…" />.`;
    },
  };
}
