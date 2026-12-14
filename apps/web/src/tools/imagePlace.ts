// Where download_image and generate_image put an image, and the line that says how to use it:
// both by the project's kind (src/targets.ts), since each framework serves files its own way.
import { TARGETS, type Target } from "@/targets";

export type ImagePlace = Target["images"];

/** The default: Next.js's public/images, used through an import. */
export const NEXT_IMAGES: ImagePlace = TARGETS.next.images;

/** The folder input a tool takes when the kind has no fixed folder (WordPress: the plugin's or theme's own). */
export const folderInput = (place: ImagePlace) =>
  place.dir ? {} : { folder: { type: "string", description: "The folder to save into, inside the plugin or theme, e.g. themes/my-theme/assets/images." } };

/** Where a new file goes: the kind's folder, or the one the agent named (kept inside the app). */
export function imageDir(place: ImagePlace, folder?: string): string {
  if (place.dir) return place.dir;
  const dir = String(folder ?? "").trim().replace(/^\/+|\/+$/g, "");
  if (!dir || dir.split("/").some((s) => s === ".." || s === "")) throw new Error("Name the folder to save into, inside the plugin or theme (e.g. themes/my-theme/assets/images).");
  return dir;
}

/** How to use a saved file: {path} is its path in the app, {url} the same without public/. */
export const placeLine = (place: ImagePlace, path: string) =>
  place.use.replaceAll("{path}", path).replaceAll("{url}", path.replace(/^public\//, ""));
