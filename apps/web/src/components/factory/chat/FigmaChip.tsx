// In the composer: a figma.com link was pasted or typed. "Use this design" sends it with a line
// that has the agent read the frame with figma_frame (src/tools/figma.ts). Without a Figma
// token yet, it opens Settings → Figma instead, and the message stays as written.
import { useAui, useAuiState } from "@assistant-ui/react";
import { findFigmaUrl } from "@/figma/url";
import { openSettingsPage } from "../plugins/openSettings";
import { ProviderIcon } from "../ProviderIcon";
import { useFigma } from "../FigmaAccount";

const designPrompt = (text: string, url: string) =>
  text.trim() === url ? `Build this Figma design: ${url}\nRead it with figma_frame first.` : `${text.trim()}\n\nRead the Figma design with figma_frame first.`;

export function FigmaChip() {
  const aui = useAui();
  const found = useAuiState((s) => (s.composer.text.includes("figma.com/") ? findFigmaUrl(s.composer.text)?.url ?? null : null));
  const asked = useAuiState((s) => s.composer.text.includes("figma_frame"));
  const account = useFigma();
  if (!found || asked || account === undefined) return null;
  return (
    <button
      type="button"
      onClick={() => {
        if (!account) { openSettingsPage("figma"); return; }
        const composer = aui.composer;
        composer.setText(designPrompt(composer.getState().text, found));
        composer.send();
      }}
      className="flex h-7 items-center gap-1.5 self-end rounded-lg border px-2.5 text-xs text-muted-foreground transition-colors hover:border-foreground/25 hover:text-foreground"
    >
      <ProviderIcon id="figma" className="size-3.5" /> {account ? "Use this design" : "Connect Figma"}
    </button>
  );
}
