// The model sources' marks, monochrome. Logos come from simple-icons (CC0 1.0; the marks
// themselves are their owners' trademarks); providers it doesn't carry get a neutral glyph.
// OpenAI's mark is providerMarks.ts's vendored copy (simple-icons dropped it). The model menu also
// passes a lab (src/ui/modelLabs.ts): meta, qwen, perplexity, nvidia. xAI has no mark here.
import { siAnthropic, siDeepseek, siFigma, siGithub, siGooglegemini, siMeta, siMistralai, siMoonshotai, siNeon, siNvidia, siOpenrouter, siPerplexity, siQwen, siSupabase, siTailscale, siVercel } from "simple-icons";
import { MARKS } from "./providerMarks";
import Bell from "lucide-react/icons/bell";
import Blocks from "lucide-react/icons/blocks";
import BookOpen from "lucide-react/icons/book-open";
import Bot from "lucide-react/icons/bot";
import Brain from "lucide-react/icons/brain";
import Cpu from "lucide-react/icons/cpu";
import Database from "lucide-react/icons/database";
import Globe from "lucide-react/icons/globe";
import Laptop from "lucide-react/icons/laptop";
import KeyRound from "lucide-react/icons/key-round";
import Palette from "lucide-react/icons/palette";
import Orbit from "lucide-react/icons/orbit";
import Plug from "lucide-react/icons/plug";
import Server from "lucide-react/icons/server";
import SlidersHorizontal from "lucide-react/icons/sliders-horizontal";
import Sparkles from "lucide-react/icons/sparkles";
import UserRound from "lucide-react/icons/user-round";
import WalletCards from "lucide-react/icons/wallet-cards";
import Zap from "lucide-react/icons/zap";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/ui/utils";
import { oauthOf } from "@/ui/oauth";

type SimpleIcon = { path: string; title: string };

const LOGOS: Record<string, SimpleIcon> = {
  anthropic: siAnthropic,
  openai: { path: MARKS.openai, title: "OpenAI" },
  chatgpt: { path: MARKS.openai, title: "ChatGPT" },
  meta: siMeta,
  qwen: siQwen,
  perplexity: siPerplexity,
  nvidia: siNvidia,
  moonshot: siMoonshotai,
  deepseek: siDeepseek,
  google: siGooglegemini,
  mistral: siMistralai,
  openrouter: siOpenrouter,
  gateway: siVercel,
  aperture: siTailscale,
  github: siGithub,
  figma: siFigma,
  supabase: siSupabase,
  neon: siNeon,
};

const GLYPHS: Record<string, LucideIcon> = {
  xai: Orbit,
  other: Sparkles,
  groq: Zap,
  litellm: Server,
  custom: SlidersHorizontal,
  ai: Sparkles,
  tokens: KeyRound,
  appearance: Palette,
  notifications: Bell,
  search: Globe,
  skills: BookOpen,
  connections: Plug,
  agent: Bot,
  memory: Brain,
  linux: Cpu,
  computer: Laptop,
  backend: Database,
  packages: Blocks,
  noveo: UserRound,
  billing: WalletCards,
};

/** `decorative`: its name is written beside it, so a screen reader hears it once. */
export function ProviderIcon({ id, className, decorative }: { id: string; className?: string; decorative?: boolean }) {
  const logo = LOGOS[id] ?? oauthOf(id)?.logo;
  if (logo)
    return (
      <svg viewBox="0 0 24 24" className={cn("size-4 shrink-0 fill-current", className)} {...(decorative ? { "aria-hidden": true } : { role: "img", "aria-label": logo.title })}>
        <path d={logo.path} />
      </svg>
    );
  const Glyph = GLYPHS[id] ?? SlidersHorizontal;
  return <Glyph className={cn("size-4 shrink-0", className)} strokeWidth={1.75} aria-hidden />;
}
