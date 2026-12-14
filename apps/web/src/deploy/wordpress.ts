// A WordPress project's two targets (./targets): its linked live site, and its wp-content as a
// .zip. The live site gets the chosen plugin and theme folders through Noveo Connect, one
// folder at a time; the plugin keeps a copy of each folder before replacing it (src/wp/connect.ts).
// Posts, orders and settings on the live site are never sent.
import { openProject } from "./targets";
import { DeployError, type DeployContext, type DeployOutcome } from "./types";

/** The folders a push sends when none were chosen: the project's own plugin or theme, else every one. */
export async function defaultFolders(): Promise<string[]> {
  const { codeFolders } = await import("@/wp/actions");
  const all = await codeFolders();
  const slug = openProject().wpSlug;
  const own = slug ? all.filter((f) => f === `plugins/${slug}` || f === `themes/${slug}`) : [];
  return own.length ? own : all;
}

export async function pushLive(ctx: DeployContext): Promise<DeployOutcome> {
  const site = openProject().wpSite;
  if (!site) throw new DeployError("This project isn't linked to a live site.", "Link one from the WordPress menu, then push.");
  const { codeFolders, pushToLiveSite } = await import("@/wp/actions");
  const present = new Set(await codeFolders());
  const folders = (ctx.pick?.length ? ctx.pick : await defaultFolders()).filter((f) => present.has(f));
  if (!folders.length) throw new DeployError("There's no plugin or theme folder to push.");
  const host = new URL(site).host;
  ctx.log(`Pushing ${folders.length} folder${folders.length === 1 ? "" : "s"} to ${host}`, "step");
  for (const [i, folder] of folders.entries()) {
    if (ctx.signal.aborted) throw new DeployError("Cancelled.");
    ctx.progress(`Pushing ${folder}`, i / folders.length);
    const r = await pushToLiveSite(site, folder);
    ctx.log(`${folder}: ${r.files} files${r.backup ? `, the old copy kept as ${r.backup}` : ""}`, "ok");
  }
  ctx.progress("Pushing", 1);
  return { url: site.replace(/\/+$/, "") };
}

export async function downloadWpContent(ctx: DeployContext): Promise<DeployOutcome> {
  ctx.log("Packing wp-content as a .zip", "step");
  const [{ exportSite }, { download }] = await Promise.all([import("@/wp/host"), import("./archive")]);
  const bytes = await exportSite();
  const filename = `${ctx.name}-wp-content.zip`;
  download(bytes, filename, "application/zip");
  ctx.log(`Saved ${filename} (${(bytes.length / 1024).toFixed(0)} KiB).`, "ok");
  return { url: filename };
}
