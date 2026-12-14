// The guides baked into the guest at ~/.factory/skills (packages/guest/skills, scripts/bake-disk.mjs):
// design and Next.js guides from Anthropic, Vercel and others. They are files the agent reads
// with read_file when it needs them, not prompt text: libfx's createSkillsAdapter (0.0.20)
// pastes every skill's whole body into the system prompt and has no on-demand loading.
// Settings → Skills (src/skillsCatalog.ts) turns guides off and adds the user's own, under user/.
import { exec } from "./linux";
import { isSkillEnabled, skillIdOf, skillText, userSkillFile } from "./skillsCatalog";

const SKILL_PATH = /^(?:~|\/home\/user)\/\.factory\/skills\/([\w./-]+)$/;

/** Whether read_file should read this path from the guides instead of the app. */
export const isSkillPath = (path: string) => SKILL_PATH.test(path.trim());

/** A guide's text (read-only; read_file's other paths stay inside the app). */
export async function readSkillFile(path: string): Promise<string> {
  const rel = SKILL_PATH.exec(path.trim())?.[1];
  if (!rel || rel.split("/").includes("..")) throw new Error(`${path} is not a guide`);
  const id = skillIdOf(rel);
  if (id && !(await isSkillEnabled(id))) throw new Error(`The ${id} guide is turned off in Settings, so don't use it.`);
  // An added guide is also kept in this browser: read it from there when the disk lacks it.
  if (id?.startsWith("user/")) {
    const saved = await userSkillFile(rel);
    if (saved !== null) return saved;
  }
  const r = await exec(`cat "/home/user/.factory/skills/${rel}"`, 15_000);
  // A guide newer than the disk (added since its bake): its SKILL.md is bundled with the page.
  const bundled = r.code !== 0 && id && !id.startsWith("user/") && rel === `${id}/SKILL.md` ? skillText(id) : null;
  if (bundled !== null) return bundled;
  if (r.code !== 0) throw new Error(`${path} does not exist (ls ~/.factory/skills to see the guides)`);
  return r.output;
}
