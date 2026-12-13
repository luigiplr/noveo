// The diagnostics tool and the harness's fix-it pass: the project's problems as one list.
// Each checker is optional: tsc and ESLint run in the guest only when the project has them
// installed and configured; next dev's log and the preview's console come from the factory.
// The parsers are pure (scripts/diagnostics.test.mjs tests them without a VM).

export type ProblemSource = "tsc" | "eslint" | "next" | "build" | "runtime" | "hydration";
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
};

// tsc --pretty false: "app/page.tsx(3,5): error TS2322: Type ..." (continuation lines are indented).
const TSC_LINE = /^(.+?)\((\d+),(\d+)\): (error|warning) (TS\d+: .*)$/;

export function parseTsc(output: string): Problem[] {
  const out: Problem[] = [];
  for (const raw of output.split("\n")) {
    const m = TSC_LINE.exec(raw.trimEnd());
    if (m) out.push({ source: "tsc", file: m[1], line: +m[2], col: +m[3], severity: m[4] === "warning" ? "warning" : "error", message: m[5] });
    else if (out.length && /^\s+\S/.test(raw)) out[out.length - 1].message += "\n" + raw.trim();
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

const ERROR_HEAD = /error|⨯|failed|cannot|unexpected|not defined|module not found/i;
const FILE_AT = /(?:^|\s|\.\/)((?:app|src|components|lib|pages|public|styles)\/[\w./@()[\]-]+\.(?:[cm]?[jt]sx?|css)):(\d+)(?::(\d+))?/;

/**
 * next dev's current compile errors: the error blocks after its last successful compile
 * (an older error that a later compile fixed is not a problem any more).
 */
export function parseNextLog(log: string): Problem[] {
  const lines = log.split("\n");
  let from = 0;
  for (let i = lines.length - 1; i >= 0; i--) if (/✓ Compiled|✓ Ready/.test(lines[i])) { from = i + 1; break; }
  const seen = new Set<string>();
  const out: Problem[] = [];
  for (let i = from; i < lines.length; i++) {
    if (!ERROR_HEAD.test(lines[i]) || /^\s*(GET|POST|HEAD) /.test(lines[i])) continue;
    const block = [lines[i]];
    while (block.length < 12 && i + 1 < lines.length && /^(\s|>|\||\d)/.test(lines[i + 1])) block.push(lines[++i]);
    const message = block.join("\n").trim();
    if (seen.has(message)) continue;
    seen.add(message);
    const at = FILE_AT.exec(message);
    out.push({ source: "next", severity: "error", message, ...(at ? { file: at[1], line: +at[2], ...(at[3] ? { col: +at[3] } : {}) } : {}) });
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
      ...(at ? { file: at[1], line: +at[2] } : {}),
    };
  });
}

/** The guest's checkers: each runs only if the project has it (installed and configured). */
const HAS_TSC = "test -x node_modules/.bin/tsc && test -f tsconfig.json";
const HAS_ESLINT = "test -x node_modules/.bin/eslint && ls eslint.config.* .eslintrc* >/dev/null 2>&1";

export type DiagnosticsResult = { problems: Problem[]; ran: ProblemSource[]; skipped: string[] };

export async function runDiagnostics(host: DiagnosticsHost): Promise<DiagnosticsResult> {
  const problems: Problem[] = [];
  const ran: ProblemSource[] = [];
  const skipped: string[] = [];
  // One at a time: the guest's CPU is emulated, and two Node processes beside next dev slow all three.
  const tsc = await host.exec(`${HAS_TSC} || exit 99; node_modules/.bin/tsc --noEmit --pretty false -p . 2>&1`, 120_000);
  if (tsc.code === 99) skipped.push("tsc (no TypeScript in this project)");
  else if (tsc.code === null) skipped.push("tsc (took over 2 minutes)");
  else { ran.push("tsc"); problems.push(...parseTsc(tsc.output)); }

  const lint = await host.exec(`${HAS_ESLINT} || exit 99; node_modules/.bin/eslint -f json . 2>/dev/null`, 120_000);
  if (lint.code === 99) skipped.push("eslint (not set up in this project)");
  else if (lint.code === null) skipped.push("eslint (took over 2 minutes)");
  else { ran.push("eslint"); problems.push(...parseEslint(lint.output)); }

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

/** The harness's follow-up after a turn whose writes left errors: at most this many per turn. */
export const FIX_ROUNDS = 1;

export function fixPrompt(r: DiagnosticsResult): string {
  return `The harness ran diagnostics after your changes and found problems. Fix them (only these; don't start other work), then call check_preview. If one isn't yours to fix, say so in a sentence.\n\n${formatDiagnostics({ ...r, problems: errorsOf(r) }, 25)}`;
}
