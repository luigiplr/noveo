// The guides baked into the guest at ~/.factory/skills (guest/skills, scripts/bake-disk.mjs):
// design and Next.js guides from Anthropic, Vercel and others. They are files the agent reads
// with read_file when it needs them, not prompt text: libfx's createSkillsAdapter (0.0.20)
// pastes every skill's whole body into the system prompt and has no on-demand loading.
import { exec } from "./linux";

const SKILL_PATH = /^(?:~|\/home\/user)\/\.factory\/skills\/([\w./-]+)$/;

/** Whether read_file should read this path from the guides instead of the app. */
export const isSkillPath = (path: string) => SKILL_PATH.test(path.trim());

/** A guide's text (read-only; read_file's other paths stay inside the app). */
export async function readSkillFile(path: string): Promise<string> {
  const rel = SKILL_PATH.exec(path.trim())?.[1];
  if (!rel || rel.split("/").includes("..")) throw new Error(`${path} is not a guide`);
  const r = await exec(`cat "/home/user/.factory/skills/${rel}"`, 15_000);
  if (r.code !== 0) throw new Error(`${path} does not exist (ls ~/.factory/skills to see the guides)`);
  return r.output;
}
