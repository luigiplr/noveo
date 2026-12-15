// Each CLI harness's logo as an SVG path in a 24 × 24 box, from simple-icons (CC0 1.0; the marks
// are their owners' trademarks): Claude Code, OpenCode and pi. Codex uses OpenAI's mark
// (providerMarks.ts), which simple-icons no longer carries. HarnessMark draws them; the CLI
// pane's starting picture (harnessStartScene.ts) lays points over them.
import { siClaudecode, siOpencode, siPi } from "simple-icons";
import type { HarnessId } from "@/harness/catalog";
import { MARKS } from "../providerMarks";

export const LOGOS: Record<Exclude<HarnessId, "fx">, { path: string; hex: string }> = {
  claude: siClaudecode,
  codex: { path: MARKS.openai, hex: "000000" },
  opencode: siOpencode,
  pi: siPi,
};

/** A logo's brand colour; none for a black mark, which follows the text colour so it shows in dark mode too. */
export const brandColor = (logo: { hex: string }) => (logo.hex !== "000000" ? `#${logo.hex}` : undefined);
