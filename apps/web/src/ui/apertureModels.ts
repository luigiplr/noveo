// Aperture lists the current Claude models under its own spelling. These are the ids it
// answers with, so libfx sees the model it asked for. Every other model is listed as it is.
export const APERTURE_CLAUDE: Array<[listed: string, id: string]> = [
  ["claude-sonnet-5-5", "anthropic/claude-sonnet-5.5"],
  ["claude-opus-5-5", "anthropic/claude-opus-5.5"],
  ["claude-haiku-5-5", "anthropic/claude-haiku-5.5"],
  ["claude-fable-5-2", "anthropic/claude-fable-5.2"],
];

/** Aperture's list as it's offered: the Claude models first, by the ids it answers with, then the rest. */
export function apertureModelIds(listed: string[]): string[] {
  const claude = APERTURE_CLAUDE.filter(([l]) => listed.includes(l)).map(([, id]) => id);
  const rest = listed.filter((x) => !APERTURE_CLAUDE.some(([l]) => l === x));
  return [...new Set([...claude, ...rest])];
}
