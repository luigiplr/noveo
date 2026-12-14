// "Use your agent" in Publish: the project as a .zip in the visitor's Downloads, and a prompt on
// the clipboard that tells their own coding agent (Claude Code, Codex, Cursor…) what the files
// are and what to do with them. Nothing is uploaded: the .zip is made in this tab.
import { zip } from "./archive";
import { forHost } from "./source";
import type { Handoff } from "./handoffPrompt";
import type { DeployContext, SourceFile } from "./types";

type Ctx = Pick<DeployContext, "log" | "progress" | "signal">;

/** The .zip for the handoff: a WordPress project's chosen folders, or any other app's source as a host builds it. */
export async function handoffZip(h: Handoff, ctx: Ctx): Promise<Uint8Array> {
  const root = h.file.replace(/\.zip$/, "");
  if (h.kind === "wordpress") {
    const { folderFiles } = await import("@/wp/actions");
    const files: SourceFile[] = [];
    for (const f of h.folders ?? []) for (const e of await folderFiles(f)) files.push({ path: `wp-content/${f}/${e.path}`, bytes: e.data });
    return zip(files, root);
  }
  const { linuxGuest } = await import("./guest");
  return zip(forHost(await linuxGuest.source(ctx), ctx.log, "", h.kind), root);
}
