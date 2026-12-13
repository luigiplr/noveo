// generate_image's pure parts (src/tools/image.ts): which providers have an images API, and file
// naming. Apart so scripts/image-tool.test.mjs runs them without a VM.
import type { ModelRoute } from "../agent";

/** Providers (settings preset names) with an images API, and the model each uses. */
const IMAGE_APIS: Record<string, { label: string; model: string; body?: Record<string, unknown> }> = {
  openai: { label: "OpenAI", model: "gpt-image-1" },
  xai: { label: "xAI", model: "grok-2-image", body: { response_format: "b64_json" } },
};

type Endpoint = { url: string; label: string; model: string; body?: Record<string, unknown>; key: () => Promise<string> };

export function imageEndpoint(route: ModelRoute): Endpoint | null {
  if (route.kind !== "openai") return null;
  const api = IMAGE_APIS[route.name];
  if (!api) return null;
  const key = async () => (route.token ? await route.token() : route.apiKey?.trim() ?? "");
  return { url: `${route.baseUrl.replace(/\/+$/, "")}/images/generations`, ...api, key };
}

/** The file type from the image's first bytes. */
export function extensionOf(b: Uint8Array): "png" | "jpg" | "webp" {
  if (b[0] === 0xff && b[1] === 0xd8) return "jpg";
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) return "webp";
  return "png";
}

export const slugOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "image";

