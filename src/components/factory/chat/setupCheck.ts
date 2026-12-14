// Whether the Chat can send: no model source chosen, or one missing its key or sign-in.
// Kept apart from Setup.tsx so the app's header can use it without the card's imports.
import { presetOf, problems, type ModelSettings, type PresetId } from "@/ui/settings";

export type Setup = { preset: PresetId | null; title: string; body: string };

/** What stops the Chat from sending, as a setup step, or null when a model is ready. */
export function setupOf(s: ModelSettings): Setup | null {
  if (s.unset) return { preset: null, title: "Add a model to start", body: "Sign in or paste a key. What you typed stays here and sends once it's set up." };
  const errors = problems(s).filter((p) => p.level === "error");
  if (!errors.length) return null;
  const label = presetOf(s.preset).label;
  const field = errors[0]!.field;
  if (field === "account") return { preset: s.preset, title: `Sign in to ${label}`, body: "Then your message sends." };
  if (field === "apiKey") return { preset: s.preset, title: `${label} needs a key`, body: "Paste one in Settings and your message sends." };
  return { preset: s.preset, title: `Finish setting up ${label}`, body: errors[0]!.text };
}

