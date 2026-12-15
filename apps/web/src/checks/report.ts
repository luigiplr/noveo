// Check everything: the three checks' results as one report, grouped by kind (code, security,
// accessibility), worst first, with what each "Fix it" sends to the agent and the text the
// check_everything tool returns. Pure, for `node --test` (scripts/check-everything.test.mjs);
// src/checks/run.ts runs the checks.
import type { DiagnosticsResult, Problem, ProblemSource } from "../diagnostics.ts";
import type { Level, Report } from "../security/types.ts";
import { LEVEL_LABEL, where as findingWhere } from "../security/report.ts";

export type CheckKind = "code" | "security" | "access";

/** One axe-core violation, as much of it as the report uses. */
type Violation = {
  id: string;
  impact?: string | null;
  help: string;
  helpUrl: string;
  nodes: { target: unknown; failureSummary?: string }[];
};
type AuditResult = { route: string; violations: Violation[] };

/** A check's answer: what it found, or why it didn't run. Missing while it runs. */
export type Outcome<T> = { ok: true; value: T } | { ok: false; error: string };
export type Parts = { code?: Outcome<DiagnosticsResult>; security?: Outcome<Report>; access?: Outcome<AuditResult> };

export type CheckItem = {
  kind: CheckKind;
  level: Level;
  title: string;
  detail?: string;
  /** file:line, or the page's route. */
  where?: string;
  /** Which checker found it: TypeScript, oxlint, an axe rule… */
  source?: string;
  /** Everything the agent needs to fix it. */
  brief: string;
};

export type Group = {
  kind: CheckKind;
  label: string;
  items: CheckItem[];
  counts: Record<Level, number>;
  /** Still running. */
  pending: boolean;
  /** It didn't run, in words. */
  error?: string;
  /** What it couldn't check. */
  skipped: string[];
};

export type Merged = { groups: Group[]; counts: Record<Level, number>; total: number; pending: boolean };

const RANK: Record<Level, number> = { must: 0, should: 1, note: 2 };
const LABEL: Record<CheckKind, string> = { code: "Code", security: "Security", access: "Accessibility" };
const ORDER: CheckKind[] = ["code", "security", "access"];
const TOOL: Record<CheckKind, string> = { code: "diagnostics", security: "security_check", access: "audit_page" };
const ASK: Record<CheckKind, string> = { code: "Fix this problem.", security: "Fix this security issue.", access: "Fix this accessibility issue." };

const SOURCE: Record<ProblemSource, string> = { tsc: "TypeScript", eslint: "ESLint", oxlint: "oxlint", next: "Dev server", build: "Build", runtime: "Console", hydration: "Hydration" };

const cut = (t: string, n: number) => (t.length <= n ? t : t.slice(0, n - 1).trimEnd() + "…");

function fromProblem(p: Problem): CheckItem {
  const [head = "", ...rest] = p.message.trim().split("\n");
  const at = p.file ? `${p.file}${p.line ? `:${p.line}${p.col ? `:${p.col}` : ""}` : ""}` : undefined;
  const detail = rest.join("\n").trim();
  return {
    kind: "code",
    level: p.severity === "error" ? "must" : "should",
    title: cut(head.trim(), 200),
    ...(detail ? { detail: cut(detail, 400) } : {}),
    ...(at ? { where: at } : {}),
    source: SOURCE[p.source],
    brief: `[${p.source}${p.severity === "warning" ? " warning" : ""}] ${at ? `${at} ` : ""}${p.message.trim()}`,
  };
}

function fromViolation(v: Violation, route: string): CheckItem {
  const level: Level = v.impact === "critical" || v.impact === "serious" ? "must" : v.impact === "moderate" ? "should" : "note";
  const target = (n: { target: unknown }) => (Array.isArray(n.target) ? n.target.map(String).join(" ") : String(n.target));
  const nodes = v.nodes.slice(0, 5).map((n) => `  ${target(n)}: ${(n.failureSummary ?? "").split("\n").slice(1, 2).join("").trim().slice(0, 200)}`);
  const count = `${v.nodes.length} element${v.nodes.length === 1 ? "" : "s"}`;
  return {
    kind: "access",
    level,
    title: v.help,
    detail: v.nodes[0] ? `${count}, like ${cut(target(v.nodes[0]), 80)}` : count,
    where: route,
    source: v.id,
    brief: `[${v.impact ?? "minor"}] ${v.id} on ${route}: ${v.help} (${count}) ${v.helpUrl}\n${nodes.join("\n")}`,
  };
}

const byLevel = (a: CheckItem, b: CheckItem) => RANK[a.level] - RANK[b.level] || (a.where ?? "~").localeCompare(b.where ?? "~");

function count(items: CheckItem[]): Record<Level, number> {
  const c = { must: 0, should: 0, note: 0 };
  for (const i of items) c[i.level]++;
  return c;
}

function group(kind: CheckKind, o: Outcome<unknown> | undefined, items: () => CheckItem[], skipped: () => string[]): Group {
  const base = { kind, label: LABEL[kind], pending: !o, skipped: [] as string[] };
  if (!o || !o.ok) return { ...base, items: [], counts: count([]), ...(o && !o.ok ? { error: o.error } : {}) };
  const list = items().sort(byLevel);
  return { ...base, items: list, counts: count(list), skipped: skipped() };
}

/** The worst level a group has, as a rank (3 when it has nothing). */
const worst = (g: Group) => (g.counts.must ? 0 : g.counts.should ? 1 : g.counts.note ? 2 : 3);
/** How many items a group has at its worst level. */
const atWorst = (g: Group) => g.counts.must || g.counts.should || g.counts.note;

/** The three results as one report: each group's items worst first, and the groups ordered by their worst item, then by how many of it, then by size. */
export function mergeChecks(p: Parts): Merged {
  const groups = [
    group("code", p.code, () => (p.code?.ok ? p.code.value.problems.map(fromProblem) : []), () => (p.code?.ok ? p.code.value.skipped : [])),
    group("security", p.security, () => (p.security?.ok ? p.security.value.findings.map((f) => ({
      kind: "security" as const,
      level: f.level,
      title: f.title,
      detail: f.detail,
      ...(findingWhere(f) ? { where: findingWhere(f) } : {}),
      brief: `[${LEVEL_LABEL[f.level]}] ${f.title}${findingWhere(f) ? ` (${findingWhere(f)})` : ""}\n${f.detail}\nFix: ${f.fix}`,
    })) : []), () => (p.security?.ok ? p.security.value.skipped : [])),
    group("access", p.access, () => {
      if (!p.access?.ok) return [];
      const { route, violations } = p.access.value;
      return violations.map((v) => fromViolation(v, route));
    }, () => []),
  ].sort((a, b) => worst(a) - worst(b) || atWorst(b) - atWorst(a) || b.items.length - a.items.length || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  const all = groups.flatMap((g) => g.items);
  return { groups, counts: count(all), total: all.length, pending: groups.some((g) => g.pending) };
}

/** "2 must fix, 1 should fix, 3 notes", or null when there's nothing. */
export function countLine(c: Record<Level, number>): string | null {
  const parts = [c.must && `${c.must} must fix`, c.should && `${c.should} should fix`, c.note && `${c.note} ${c.note === 1 ? "note" : "notes"}`].filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}

/** What one item's "Fix it" sends: a short ask, with the details attached. */
export function fixItem(i: CheckItem): { text: string; files: { name: string; text: string }[] } {
  return { text: ASK[i.kind], files: [{ name: `${LABEL[i.kind]} check`, text: `${i.brief}\n\nRun ${TOOL[i.kind]} again when you're done.` }] };
}

/** check_everything's answer for the agent: every group, worst first, capped. */
export function formatChecks(m: Merged, max = 60): string {
  const out = [`Check everything: ${countLine(m.counts) ?? "nothing found"}.`];
  let left = max;
  for (const g of m.groups) {
    if (g.error) { out.push(`${g.label}: didn't run (${g.error}).`); continue; }
    const rows = g.items.slice(0, Math.max(0, left)).map((i) => `- [${LEVEL_LABEL[i.level].toLowerCase()}] ${i.brief.replace(/^\[[^\]]*\]\s*/, "")}`);
    left -= rows.length;
    const more = g.items.length - rows.length;
    out.push([`${g.label}: ${countLine(g.counts) ?? "nothing found"}.`, ...rows, ...(more > 0 ? [`…and ${more} more (run ${TOOL[g.kind]} for all of them).`] : []), ...(g.skipped.length ? [`Not checked: ${g.skipped.join("; ")}.`] : [])].join("\n"));
  }
  return out.join("\n\n");
}
