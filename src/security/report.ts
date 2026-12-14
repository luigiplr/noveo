// The check's report in words: sorted findings, the counts the UI shows, the text the agent's
// tool returns, and the message "Fix with the agent" sends. Pure, for `node --test`.
import type { Finding, Level, Report } from "./types";

const ORDER: Record<Level, number> = { must: 0, should: 1, note: 2 };
export const LEVEL_LABEL: Record<Level, string> = { must: "Must fix", should: "Should fix", note: "Note" };

export const sortFindings = (f: Finding[]) =>
  [...f].sort((a, b) => ORDER[a.level] - ORDER[b.level] || (a.file ?? "~").localeCompare(b.file ?? "~") || (a.line ?? 0) - (b.line ?? 0));

/** One finding per place and title: two checks can meet on the same line. */
export function dedupe(f: Finding[]): Finding[] {
  const seen = new Set<string>();
  return f.filter((x) => { const k = `${x.file}:${x.line}:${x.title}`; return !seen.has(k) && !!seen.add(k); });
}

export const where = (f: Finding) => (f.file ? `${f.file}${f.line ? `:${f.line}` : ""}` : "");

export function counts(r: Report): Record<Level, number> {
  const c = { must: 0, should: 0, note: 0 };
  for (const f of r.findings) c[f.level]++;
  return c;
}

/** "2 must fix, 1 should fix", or null when there's nothing. */
export function summary(r: Report): string | null {
  const c = counts(r);
  const parts = [c.must && `${c.must} must fix`, c.should && `${c.should} should fix`, c.note && `${c.note} ${c.note === 1 ? "note" : "notes"}`].filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}

/** security_check's answer for the agent. */
export function formatReport(r: Report): string {
  const head = summary(r) ? `Security check: ${summary(r)}.` : "Security check: nothing found.";
  const body = sortFindings(r.findings).map((f) => `- [${LEVEL_LABEL[f.level].toLowerCase()}] ${f.title}${where(f) ? ` (${where(f)})` : ""}\n  ${f.detail}\n  Fix: ${f.fix}`);
  return [
    head,
    body.join("\n"),
    `Checked: ${r.ran.join("; ")}.`,
    r.skipped.length ? `Not checked: ${r.skipped.join("; ")}.` : "",
    r.findings.some((f) => f.check === "auth" || f.check === "html" || f.check === "cors") ? "The code checks are pattern matches: confirm each one in the file before changing it." : "",
  ].filter(Boolean).join("\n\n");
}

/** What "Fix with the agent" sends: a short ask, with the findings attached. */
export function fixMessage(findings: Finding[]): { text: string; files: { name: string; text: string }[] } {
  const list = sortFindings(findings);
  const text = list.length === 1 ? "Fix this security issue." : `Fix these ${list.length} security issues.`;
  const body = list.map((f) => `[${LEVEL_LABEL[f.level]}] ${f.title}${where(f) ? ` (${where(f)})` : ""}\n${f.detail}\nFix: ${f.fix}`).join("\n\n");
  return { text, files: [{ name: "Security check", text: `${body}\n\nRun security_check again when you're done.` }] };
}
