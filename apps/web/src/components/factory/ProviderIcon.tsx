// The model sources' marks, monochrome. Logos come from simple-icons (CC0 1.0; the marks
// themselves are their owners' trademarks); providers it doesn't carry get a neutral glyph.
// OpenAI's mark is providerMarks.ts's vendored copy (simple-icons dropped it). The model menu also
// passes a lab (src/ui/modelLabs.ts): meta, qwen, perplexity, nvidia. xAI has no mark here.
import { siAnthropic, siDeepseek, siGithub, siGooglegemini, siMeta, siMistralai, siMoonshotai, siNeon, siNvidia, siOpenrouter, siPerplexity, siQwen, siSupabase, siTailscale, siVercel } from "simple-icons";
import { MARKS } from "./providerMarks";
import { Bell, Blocks, BookOpen, Bot, Brain, Cpu, Database, Globe, Laptop, KeyRound, Palette, Orbit, Plug, Server, SlidersHorizontal, Sparkles, UserRound, WalletCards, Zap, type LucideIcon } from "lucide-react";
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

export function ProviderIcon({ id, className }: { id: string; className?: string }) {
  const logo = LOGOS[id] ?? oauthOf(id)?.logo;
  if (logo)
    return (
      <svg viewBox="0 0 24 24" className={cn("size-4 shrink-0 fill-current", className)} role="img" aria-label={logo.title}>
        <path d={logo.path} />
      </svg>
    );
  const Glyph = GLYPHS[id] ?? SlidersHorizontal;
  return <Glyph className={cn("size-4 shrink-0", className)} strokeWidth={1.75} aria-hidden />;
}
