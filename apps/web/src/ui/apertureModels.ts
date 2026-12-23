// Aperture can list one Claude model twice: as claude-sonnet-5-5 and as anthropic/claude-sonnet-5.5.
// The second is the id it answers with, so that one is offered. A model listed only as
// claude-opus-5-6 stays that way: Aperture has no route for a spelling it doesn't list.

/** The id Aperture answers with for a Claude model it lists by its bare name. */
const answersAs = (id: string) => (id.startsWith("claude-") ? `anthropic/${id.replace(/-(\d+)-(\d{1,2})$/, "-$1.$2")}` : id);

/** Aperture's list as it's offered: the Claude models first, each once, then the rest. */
export function apertureModelIds(listed: string[]): string[] {
  const all = new Set(listed);
  const ids = [...new Set(listed.map((id) => (all.has(answersAs(id)) ? answersAs(id) : id)))];
  const isClaude = (id: string) => /^(anthropic\/)?claude-/.test(id);
  return [...ids.filter(isClaude), ...ids.filter((id) => !isClaude(id))];
}
