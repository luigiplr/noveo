// Ordinary coding turns don't need the schemas for images, deployment, databases, plugins and
// every browser action up front. Keeping the core list short saves input tokens on every model
// round. Specialized requests use the full catalog; authorized host_* tools are always kept.
export type AgentProfile = "write" | "focused" | "full";

const FOCUSED = new Set([
  "list_files", "read_file", "write_file", "write_files", "write_and_run", "edit_file", "search_code", "run",
  "task_status", "task_stop", "update_todos", "check_preview", "diagnostics", "read_skill",
  "spawn_agent", "ask_user",
]);

export const toolInFocusedProfile = (name: string) => FOCUSED.has(name) || name.startsWith("host_");

const WRITE = new Set(["read_file", "write_file", "write_files", "write_and_run", "edit_file", "run", "task_status", "task_stop"]);
export const toolInProfile = (name: string, profile: AgentProfile) => profile === "full" || (profile === "write" ? WRITE.has(name) : toolInFocusedProfile(name));

// Negated instructions ("no preview", "don't use browser tools") don't themselves make a task
// visual. Remove those clauses before looking for a specialized capability. Every service in
// add_integration's catalog (tools/integrationCatalog.ts) must be named here, or asking for it
// leaves the tool out.
const SPECIALIZED = /https?:\/\/|\b(?:web search|web fetch|search_docs|documentation|docs|images?|pictures?|photos?|screenshots?|browser|click|navigate|preview|visual|design review|audit|security|publish|deploy|plugins?|packages?|integrations?|stripe|payments?|checkout|resend|emails?|upstash|redis|ai sdk|supabase|neon|database|postgres|sql|memory|remember|restore|history|versions?|share|notify|notification|native|workspace|computer|folders?|downloads?|uploads?|generate|undo)\b/i;

export function profileFor(prompt: string): AgentProfile {
  // An explicit bounded write/test task needs neither exploration nor visual tools. Keep read_file
  // for fixing failures and run for its tests, but omit the rest of the core catalog too.
  if (/\b(?:do not|don't|never|no)\b[^.\n]*\bexplor/i.test(prompt) && /\b(?:do not|don't|never|no)\b[^.\n]*\bpreview/i.test(prompt)) return "write";
  const positive = prompt.replace(/\b(?:no|not|never|without|avoid|skip|don't|do not)\b[^.\n]*/gi, "");
  return SPECIALIZED.test(positive) ? "full" : "focused";
}
