// The diagnostics tool and the harness's fix-it pass: the project's problems as one list.
// Each checker is optional. The typecheck and lint are native binaries, so they run in seconds
// on the emulated CPU: TypeScript 7 (the Go port) whenever the project has a tsconfig.json, and
// oxlint (Rust) on every project. Both are installed once into Linux (TOOLS), shared by every
// project; if that can't happen, the project's own tsc and ESLint run as before. next dev's log
// and the preview's console come from the factory.
// The parsers are pure (scripts/diagnostics.test.mjs tests them without a VM).

import { lintCommand } from "./projectLint.ts";
import { GUEST_BUN } from "./guestBun.ts";

export type ProblemSource = "tsc" | "eslint" | "oxlint" | "next" | "build" | "runtime" | "hydration";
export type Problem = { source: ProblemSource; message: string; file?: string; line?: number; col?: number; severity: "error" | "warning" };

/** What the checks need from the page and the guest. */
export type DiagnosticsHost = {
  /** A shell command in the app directory (busybox sh, Node on PATH). */
  exec(command: string, timeoutMs: number): Promise<{ code: number | null; output: string }>;
  /** next dev's log, or null when the preview runs the in-tab build. */
  nextLog(): Promise<string | null>;
  /** The in-tab build's errors, when that is what the preview runs and it failed. */
  buildErrors(): string | null;
  /** The preview's console errors since its last load (reloads it first when asked). */
  runtimeErrors(): Promise<string[]>;
  /** The typecheck in the page (tsrs, src/typecheck/): tsc's text, or null to check in Linux instead. */
  typecheck?(): Promise<{ output: string } | null>;
};

/** Only TS5xxx errors (options this TypeScript dropped): the config was refused, nothing was checked. */
export function configRefused(output: string): boolean {
  const all = parseTsc(output);
  return all.length > 0 && all.every((p) => /^TS5\d{3}\b/.test(p.message));
}

// tsc --pretty false: "app/page.tsx(3,5): error TS2322: Type ..." (continuation lines are indented).
const TSC_LINE = /^(.+?)\((\d+),(\d+)\): (error|warning) (TS\d+: .*)$/;

export function parseTsc(output: string): Problem[] {
  const out: Problem[] = [];
  for (const raw of output.split("\n")) {
    const m = TSC_LINE.exec(raw.trimEnd());
    if (m) out.push({ source: "tsc", file: m[1]!, line: +m[2]!, col: +m[3]!, severity: m[4] === "warning" ? "warning" : "error", message: m[5]! });
    else if (out.length && /^\s+\S/.test(raw)) out[out.length - 1]!.message += "\n" + raw.trim();
  }
  return out;
}

type EslintFile = { filePath: string; messages: { ruleId: string | null; severity: number; message: string; line?: number; column?: number }[] };

/** `eslint -f json` output; paths are made relative to the app. */
export function parseEslint(json: string, root = "/home/user/app/"): Problem[] {
  let files: EslintFile[];
  try {
    files = JSON.parse(json.slice(json.indexOf("[")));
  } catch {
    return [];
  }
  return files.flatMap((f) =>
    f.messages.map((m) => ({
      source: "eslint" as const,
      file: f.filePath.startsWith(root) ? f.filePath.slice(root.length) : f.filePath,
      line: m.line,
      col: m.column,
      severity: m.severity >= 2 ? ("error" as const) : ("warning" as const),
      message: m.ruleId ? `${m.message} (${m.ruleId})` : m.message,
    })),
  );
}

// oxlint --format unix: "src/b.js:2:1: message [Warning/eslint(no-debugger)]", one line each, so a
// long report cut short by the guest's output cap still parses.
const OXLINT_LINE = /^(.+?):(\d+):(\d+): (.*) \[(Error|Warning)\/([^\]]+)\]$/;

/** `oxlint --format unix` output. */
export function parseOxlint(output: string): Problem[] {
  const out: Problem[] = [];
  for (const raw of output.split("\n")) {
    const m = OXLINT_LINE.exec(raw.trimEnd());
    if (m) out.push({ source: "oxlint", file: m[1]!.replace(/^\.\//, ""), line: +m[2]!, col: +m[3]!, severity: m[5] === "Error" ? "error" : "warning", message: `${m[4]} (${m[6]})` });
  }
  return out;
}

const ERROR_HEAD = /error|⨯|failed|cannot|unexpected|not defined|module not found/i;
const FILE_AT = /(?:^|\s|\.\/)((?:app|src|components|lib|pages|public|styles)\/[\w./@()[\]-]+\.(?:[cm]?[jt]sx?|css)):(\d+)(?::(\d+))?/;

/**
 * next dev's current compile errors: the error blocks after its last successful compile
 * (an older error that a later compile fixed is not a problem any more).
 */
export function parseNextLog(log: string): Problem[] {
  const lines = log.split("\n");
  let from = 0;
  for (let i = lines.length - 1; i >= 0; i--) if (/✓ Compiled|✓ Ready/.test(lines[i]!)) { from = i + 1; break; }
  const seen = new Set<string>();
  const out: Problem[] = [];
  for (let i = from; i < lines.length; i++) {
    const head = lines[i]!;
    if (!ERROR_HEAD.test(head) || /^\s*(GET|POST|HEAD) /.test(head)) continue;
    const block = [head];
    while (block.length < 12 && i + 1 < lines.length && /^(\s|>|\||\d)/.test(lines[i + 1]!)) block.push(lines[++i]!);
    const message = block.join("\n").trim();
    if (seen.has(message)) continue;
    seen.add(message);
    const at = FILE_AT.exec(message);
    out.push({ source: "next", severity: "error", message, ...(at ? { file: at[1]!, line: +at[2]!, ...(at[3] ? { col: +at[3] } : {}) } : {}) });
  }
  return out;
}

/** The preview's console errors, hydration warnings told apart. */
export function parseRuntime(errors: string[]): Problem[] {
  return [...new Set(errors)].slice(0, 20).map((message) => {
    const at = FILE_AT.exec(message);
    return {
      source: /hydrat|server rendered (html|text)|didn't match the client/i.test(message) ? ("hydration" as const) : ("runtime" as const),
      severity: "error" as const,
      message: message.slice(0, 1500),
      ...(at ? { file: at[1]!, line: +at[2]! } : {}),
    };
  });
}

/** The guest's checkers: each runs only if the project has it (installed and configured). */
const HAS_TSC = "test -x node_modules/.bin/tsc && test -f tsconfig.json";
const HAS_ESLINT = "test -x node_modules/.bin/eslint && ls eslint.config.* .eslintrc* >/dev/null 2>&1";

/**
 * The native checkers, in one folder outside every project, installed by bun on first use
 * (through the guest's registry proxy). Exact versions, at least two weeks old (AGENTS.md).
 */
export const TOOLS = "$HOME/.local/share/noveo-check";
const TOOL_VERSIONS = "typescript@7.0.2 oxlint@1.95.0";
const ENSURE_TOOLS = `T=${TOOLS}; [ -x "$T/node_modules/.bin/oxlint" ] && [ -x "$T/node_modules/.bin/tsc" ] && [ "$(cat "$T/.versions" 2>/dev/null)" = "${TOOL_VERSIONS}" ] && exit 0
mkdir -p "$T" && cd "$T" && echo '{"private":true}' > package.json && bun add ${TOOL_VERSIONS} >/tmp/noveo-check.log 2>&1 && echo "${TOOL_VERSIONS}" > .versions`;
/** oxlint with the project's own config, else the rules for its kind (src/projectLint.ts). */
// The checkers' node_modules/.bin entries are `#!/usr/bin/env node` launchers, and Linux has no Node:
// Bun runs them (src/guestBun.ts).
const RUN = `${GUEST_BUN} --bun`;
const OXLINT = lintCommand(`${RUN} ${TOOLS}/node_modules/.bin/oxlint`, `${TOOLS}/lint`);

export type DiagnosticsResult = { problems: Problem[]; ran: ProblemSource[]; skipped: string[] };

export async function runDiagnostics(host: DiagnosticsHost): Promise<DiagnosticsResult> {
  const problems: Problem[] = [];
  const ran: ProblemSource[] = [];
  const skipped: string[] = [];
  // The typecheck in the page first: WebAssembly there beats any compiler on the emulated CPU.
  const inPage = host.typecheck ? await host.typecheck().catch(() => null) : null;
  const pageDone = !!inPage && !configRefused(inPage.output);
  if (pageDone) { ran.push("tsc"); problems.push(...parseTsc(inPage.output)); }

  // One at a time: the guest's CPU is emulated. The native tools first (a one-time install).
  const native = (await host.exec(`(${ENSURE_TOOLS})`, 300_000)).code === 0;

  if (native) {
    if (!pageDone) {
      const tsc = await host.exec(`test -f tsconfig.json || exit 99; ${RUN} ${TOOLS}/node_modules/.bin/tsc --noEmit --pretty false -p . 2>&1`, 120_000);
      // A config TypeScript 7 refuses (TS5xxx: options it dropped) falls back to the project's own tsc.
      const refused = tsc.code !== 99 && tsc.code !== null && configRefused(tsc.output);
      if (tsc.code === 99) skipped.push("tsc (no tsconfig.json in this project)");
      else if (tsc.code === null) skipped.push("tsc (took over 2 minutes)");
      else if (!refused) { ran.push("tsc"); problems.push(...parseTsc(tsc.output)); }
      if (refused) await projectTsc(host, ran, skipped, problems);
    }

    const lint = await host.exec(OXLINT, 120_000);
    if (lint.code === null) skipped.push("oxlint (took over 2 minutes)");
    else { ran.push("oxlint"); problems.push(...parseOxlint(lint.output)); }
  } else {
    skipped.push("the fast checkers (they couldn't be installed; see /tmp/noveo-check.log)");
    if (!pageDone) await projectTsc(host, ran, skipped, problems);
    const lint = await host.exec(`${HAS_ESLINT} || exit 99; ${RUN} node_modules/.bin/eslint -f json . 2>/dev/null`, 120_000);
    if (lint.code === 99) skipped.push("eslint (not set up in this project)");
    else if (lint.code === null) skipped.push("eslint (took over 2 minutes)");
    else { ran.push("eslint"); problems.push(...parseEslint(lint.output)); }
  }

  // The preview first: loading it makes next dev compile the route, so its log is current after.
  const runtime = parseRuntime(await host.runtimeErrors());
  const log = await host.nextLog();
  if (log !== null) { ran.push("next"); problems.push(...parseNextLog(log)); }
  const build = host.buildErrors();
  if (build) { ran.push("build"); problems.push({ source: "build", severity: "error", message: build.slice(0, 3000) }); }
  ran.push("runtime");
  problems.push(...runtime);
  return { problems, ran, skipped };
}

/** The project's own tsc (JavaScript, slow on the emulated CPU): the fallback. */
async function projectTsc(host: DiagnosticsHost, ran: ProblemSource[], skipped: string[], problems: Problem[]) {
  const tsc = await host.exec(`${HAS_TSC} || exit 99; ${RUN} node_modules/.bin/tsc --noEmit --pretty false -p . 2>&1`, 120_000);
  if (tsc.code === 99) skipped.push("tsc (no TypeScript in this project)");
  else if (tsc.code === null) skipped.push("tsc (took over 2 minutes)");
  else { ran.push("tsc"); problems.push(...parseTsc(tsc.output)); }
}

/** Errors first; warnings count but don't trigger the fix-it pass. */
export const errorsOf = (r: DiagnosticsResult) => r.problems.filter((p) => p.severity === "error");

/** The result as the agent reads it: one line (or block) per problem, capped. */
export function formatDiagnostics(r: DiagnosticsResult, max = 40): string {
  const head = `Checked: ${r.ran.join(", ")}${r.skipped.length ? `. Skipped: ${r.skipped.join("; ")}` : ""}.`;
  if (!r.problems.length) return `${head}\nNo problems found.`;
  const rows = r.problems.slice(0, max).map((p) => {
    const where = p.file ? `${p.file}${p.line ? `:${p.line}${p.col ? `:${p.col}` : ""}` : ""} ` : "";
    return `- [${p.source}${p.severity === "warning" ? " warning" : ""}] ${where}${p.message}`;
  });
  const more = r.problems.length > max ? `\n…and ${r.problems.length - max} more.` : "";
  return `${head}\n${r.problems.length} problem${r.problems.length === 1 ? "" : "s"}:\n${rows.join("\n")}${more}`;
}

/** Plain data and assets cannot introduce a compiler, lint or runtime problem of their own. */
const NO_DIAGNOSTICS = /\.(?:txt|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|mp[34]|webm|wav|pdf)$/i;

/** Whether a turn's writes need the post-turn checks. Unknown extensions take the safe path. */
export function writesNeedDiagnostics(paths: Iterable<string>): boolean {
  for (const path of paths) if (!NO_DIAGNOSTICS.test(path)) return true;
  return false;
}

/** The harness's follow-up after a turn whose writes left errors: at most this many per turn. */
export const FIX_ROUNDS = 1;

export function fixPrompt(r: DiagnosticsResult): string {
  return `The harness ran diagnostics after your changes and found problems. Fix them (only these; don't start other work), then call check_preview. If one isn't yours to fix, say so in a sentence.\n\n${formatDiagnostics({ ...r, problems: errorsOf(r) }, 25)}`;
}
