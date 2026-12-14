// `wp` in Linux: a host command this page answers with the open WordPress project's site
// (src/wp/host.ts), so fx and the terminal can run PHP against it.
//
//   wp eval '<php>'     PHP with WordPress loaded (echo what you want back)
//   wp eval-file -      the same, the code from stdin
//   wp open <path>      shows a page of the site in the preview
//   wp reload           reloads the preview
//   wp errors           PHP errors pages printed lately
import { hostState, navigate, reloadSite, runPhp } from "./host";

type Ctx = { args: readonly string[]; stdin: ReadableStream<Uint8Array>; stdout: WritableStream<Uint8Array | string>; stderr: WritableStream<Uint8Array | string> };

const HELP = `usage: wp <command>
  eval '<php>'    run PHP with WordPress loaded
  eval-file -     run PHP from stdin
  open <path>     show a page in the preview (e.g. /wp-admin/)
  reload          reload the preview
  errors          PHP errors the site printed lately
`;

async function readAll(s: ReadableStream<Uint8Array>): Promise<string> {
  const chunks: Uint8Array[] = [];
  const r = s.getReader();
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    chunks.push(value);
  }
  return new TextDecoder().decode(await new Blob(chunks as BlobPart[]).arrayBuffer());
}

async function write(s: WritableStream<Uint8Array | string>, text: string) {
  const w = s.getWriter();
  try { await w.write(text); } finally { w.releaseLock(); }
}

export async function wpCommand(ctx: Ctx): Promise<number> {
  const [cmd, ...rest] = ctx.args;
  if (!cmd || cmd === "help" || cmd === "--help") { await write(ctx.stdout, HELP); return cmd ? 0 : 1; }
  if (hostState().phase !== "ready") {
    await write(ctx.stderr, hostState().project ? "wp: WordPress is still starting; try again in a moment\n" : "wp: no WordPress project is open\n");
    return 1;
  }
  try {
    switch (cmd) {
      case "eval":
      case "eval-file": {
        const code = cmd === "eval" ? rest.join(" ") : await readAll(ctx.stdin);
        if (!code.trim()) { await write(ctx.stderr, "wp: no code\n"); return 1; }
        const body = code.replace(/^\s*<\?php\s*/, "");
        const r = await runPhp(`<?php\nrequire '/wordpress/wp-load.php';\n${body}`);
        if (r.text) await write(ctx.stdout, r.text.endsWith("\n") ? r.text : r.text + "\n");
        if (r.errors.trim()) await write(ctx.stderr, r.errors.endsWith("\n") ? r.errors : r.errors + "\n");
        return r.exitCode === 0 ? 0 : 1;
      }
      case "open":
        await navigate(rest[0] || "/");
        return 0;
      case "reload":
        await reloadSite();
        return 0;
      case "errors": {
        const errs = hostState().errors;
        await write(ctx.stdout, errs.length ? errs.map((e) => `${new Date(e.at).toLocaleTimeString()} ${e.path}\n${e.message}\n`).join("\n") : "No PHP errors.\n");
        return 0;
      }
      default:
        await write(ctx.stderr, `wp: unknown command “${cmd}”\n${HELP}`);
        return 1;
    }
  } catch (e) {
    await write(ctx.stderr, `wp: ${(e as Error).message}\n`);
    return 1;
  }
}
