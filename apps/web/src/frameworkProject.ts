// A new project of another Node framework (src/frameworks.ts, its files in src/frameworkFiles.ts), opened. Its dev server starts
// on Linux like next dev; the first project of a kind installs that kind's packages then.
import { createProject } from "@/linux";
import { projectChanged } from "@/ui/factory";
import type { NodeKind } from "./frameworks";

const enc = new TextEncoder();

export async function createFrameworkProject(name: string, kind: Exclude<NodeKind, "next">): Promise<string> {
  const title = name.trim() || "My app";
  const { STARTERS } = await import("./frameworkFiles");
  const files = STARTERS[kind](title);
  const { packTar } = await import("modern-tar");
  const tar = await packTar(Object.entries(files).map(([path, text]) => {
    const body = enc.encode(text);
    return { header: { name: `./${path}`, size: body.length, mode: 0o644, type: "file" as const }, body };
  }));
  const p = await createProject(title, { kind, tar });
  await projectChanged();
  return p.id;
}
