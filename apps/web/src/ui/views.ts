// The preview at the widths and themes a design review looks at (design_review in
// src/tools/designReview.ts): 400 px and 1440 px, light and dark. The frame is resized and its
// colour scheme set for each shot (the iframe element's color-scheme is what the page's
// prefers-color-scheme sees; a `.dark` class covers apps that switch by class), screenshotted
// with get_window_state's own capture (src/pilotPage.ts), then put back as it was.
import { windowState } from "@/pilotPage";
import { previewFrame } from "./factory";

export type View = { label: string; width: number; scheme: "light" | "dark"; data: string; mimeType: string; note?: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const frames = (w: Window) => new Promise<void>((r) => w.requestAnimationFrame(() => w.requestAnimationFrame(() => r())));

/** A screenshot as a JPEG no wider than `max` px (the model needs the layout, not every pixel). */
async function shrink(data: string, mimeType: string, max: number): Promise<{ data: string; mimeType: string }> {
  try {
    const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: mimeType }));
    const scale = Math.min(1, max / bmp.width);
    const c = new OffscreenCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    const blob = await c.convertToBlob({ type: "image/jpeg", quality: 0.8 });
    const b = new Uint8Array(await blob.arrayBuffer());
    let s = "";
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return { data: btoa(s), mimeType: "image/jpeg" };
  } catch {
    return { data, mimeType };
  }
}

export async function captureViews(widths = [400, 1440]): Promise<View[]> {
  const f = previewFrame();
  if (!f) throw new Error("The preview isn't up yet.");
  const { iframe } = f;
  const before = { width: iframe.style.width, colorScheme: iframe.style.colorScheme };
  const doc = () => iframe.contentDocument;
  const hadDark = doc()?.documentElement.classList.contains("dark") ?? false;
  const views: View[] = [];
  try {
    for (const width of widths) {
      for (const scheme of ["light", "dark"] as const) {
        iframe.style.width = `${width}px`;
        iframe.style.colorScheme = scheme;
        const d = doc();
        const w = iframe.contentWindow;
        if (!d || !w) throw new Error("The preview has no page.");
        d.documentElement.classList.toggle("dark", scheme === "dark");
        w.scrollTo(0, 0);
        await frames(w);
        await sleep(400); // transitions and lazy layout
        const matches = w.matchMedia(`(prefers-color-scheme: ${scheme})`).matches;
        const s = await windowState({ include_screenshot: true, max_elements: 1 });
        if (!s.image) continue;
        const img = await shrink(s.image.data, s.image.mimeType, width <= 480 ? 400 : 960);
        views.push({
          label: `${width} px, ${scheme}`,
          width,
          scheme,
          ...img,
          ...(!matches && !hadDark && scheme === "dark" ? { note: "the browser kept its own colour scheme here; judge dark mode from the CSS if this looks light" } : {}),
        });
      }
    }
  } finally {
    iframe.style.width = before.width;
    iframe.style.colorScheme = before.colorScheme;
    doc()?.documentElement.classList.toggle("dark", hadDark);
  }
  return views;
}
