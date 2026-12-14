// generate_image: an image from the visitor's own model provider, saved into the app's public/.
// Only providers with an images endpoint the tab can call with the visitor's key: OpenAI and xAI
// (POST {baseUrl}/images/generations). Anything else says it isn't available; there is never a
// key of ours to fall back on.
import type { HostTool } from "./types";
import type { ModelRoute } from "@/agent";
import { APP_DIR, guestExec } from "@/linux";
import { netFetch } from "@/net";
import { extensionOf, imageEndpoint, slugOf } from "./imageApi";
import { folderInput, imageDir, NEXT_IMAGES, placeLine, type ImagePlace } from "./imagePlace";

export function imageTool(route: ModelRoute, changed: (path: string) => void, place: ImagePlace = NEXT_IMAGES): HostTool {
  const ep = imageEndpoint(route);
  return {
    name: "generate_image",
    description: ep
      ? `Generates an image with the user's ${ep.label} account (${ep.model}) and saves it in ${place.dir ? `${place.dir}/` : "a folder of the plugin or theme"}. Says how to use it. Use it for photos and illustrations the design needs (a hero, product shots), not for icons (lucide-react) or simple shapes (CSS/SVG). Each call costs the user money: make one good image, not variations.`
      : "Generates an image with the user's model provider. Not available with the current provider (it needs an OpenAI or xAI API key in Settings): it will say so, and you use CSS, SVG or lucide-react instead.",
    idempotent: false,
    inputSchema: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "What the image shows: subject, setting, style, light, framing. No text in the image unless it must." },
        name: { type: "string", description: "A file name in a few words, e.g. \"hero cafe interior\"." },
        size: { type: "string", enum: ["1024x1024", "1536x1024", "1024x1536"], description: "Square, landscape or portrait. Default square." },
        ...folderInput(place),
      },
      required: ["prompt"],
    },
    async execute({ prompt, name, size, folder }: { prompt: string; name?: string; size?: string; folder?: string }, { signal }) {
      if (!ep) return "generate_image isn't available with this model provider. It works with an OpenAI or xAI API key in Settings. Use CSS, SVG or lucide-react instead.";
      const dir = imageDir(place, folder);
      const key = await ep.key();
      if (!key) return `generate_image needs a ${ep.label} API key in Settings.`;
      const r = await netFetch(ep.url, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        body: JSON.stringify({ model: ep.model, prompt: String(prompt).slice(0, 4000), n: 1, ...(size && ep.label === "OpenAI" ? { size } : {}), ...ep.body }),
        signal,
      });
      const body = await r.json().catch(() => null);
      if (!r.ok) throw new Error(`${ep.label} refused the image (HTTP ${r.status}): ${body?.error?.message ?? "no details"}`);
      const item = body?.data?.[0];
      let bytes: Uint8Array;
      if (item?.b64_json) bytes = Uint8Array.from(atob(item.b64_json), (c) => c.charCodeAt(0));
      else if (item?.url) bytes = new Uint8Array(await (await netFetch(item.url, { signal })).arrayBuffer());
      else throw new Error(`${ep.label} answered without an image.`);
      const path = `${dir}/${slugOf(name ?? String(prompt).split(/\s+/).slice(0, 5).join(" "))}-${Date.now().toString(36).slice(-4)}.${extensionOf(bytes)}`;
      const w = await guestExec("sh", ["-c", 'mkdir -p "$(dirname "$1")" && cat > "$1"', "sh", `${APP_DIR}/${path}`], { input: bytes });
      if (w.exitCode !== 0) throw new Error(`Couldn't save ${path}.`);
      changed(path);
      return `Saved ${path} (${Math.round(bytes.length / 1024)} KB). ${placeLine(place, path)}`;
    },
  };
}
