// Noveo's public PostHog project key. Public by design: it can only send events
// to the project, not read them. Terraform (infra/posthog.tf) owns the project.
export const NOVEO_POSTHOG_KEY = "phc_qSWZR8FgBe6eLAucL8dBR9YTSV9V532horWUKPGEoiaM";

/** Only the public marketing pages. Never the factory, invites, sign-in returns,
 * project data, API routes or anything a visitor typed into Noveo. */
export function isPostHogPath(path: string): boolean {
  return ["/", "/agents", "/plugins", "/privacy", "/terms"].includes(path) || /^\/build\/[a-z0-9-]+\/?$/u.test(path);
}
