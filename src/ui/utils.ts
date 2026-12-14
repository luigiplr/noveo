import { createCn } from "cn/config";

// shadcn's `cn` (clsx + tailwind-merge in one), taught the type scale in style.css (DESIGN.md).
// Without it, `text-ui` reads as a color and `cn("text-ui", "text-muted-foreground")` drops the
// size. Components import `cn` from here, never from "cn" directly: `shadcn add` writes
// `from "cn"`, so point those imports here (scripts/design-system.test.mjs checks).
export const cn = createCn({
  extend: { theme: { text: ["2xs", "ui", "title", "heading"] } },
});
