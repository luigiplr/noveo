// The shell side of fx's in-page commands (`browser`, `todos`, `integrate`; fxBrowser.ts and
// fxCommands.ts): a command line split into words, and its arguments read. No imports, so
// scripts/agent-tools.test.mjs runs it in node.
import type { Todo, TodoStatus } from "./todos";

/** Shell words, with '…' and "…" quoting; null when the line has a pipe, `;`, `&&`, `>` or the like outside quotes. */
export function words(line: string): string[] | null {
  const out: string[] = [];
  let cur = "", has = false, q: "'" | '"' | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (q === "'") { if (c === "'") q = null; else cur += c; continue; }
    if (q === '"') {
      if (c === '"') q = null;
      else if (c === "\\" && i + 1 < line.length && '"\\$`'.includes(line[i + 1]!)) cur += line[++i];
      else cur += c;
      continue;
    }
    if (c === "'" || c === '"') { q = c; has = true; continue; }
    if (c === "\\" && i + 1 < line.length) { cur += line[++i]; has = true; continue; }
    if (/\s/.test(c)) { if (has) out.push(cur); cur = ""; has = false; continue; }
    if ("|;&<>`$()".includes(c)) return null;
    cur += c; has = true;
  }
  if (q) return null;
  if (has) out.push(cur);
  return out;
}

type Props = Record<string, { type?: string | string[] }>;

/**
 * `{"a":1}` or `a=1 b=text`: values are JSON when they parse, text otherwise. A property the
 * schema says is a string stays the text it was typed as (text=123 is "123", not 123).
 */
export function argsOf(rest: string[], props: Props = {}): Record<string, unknown> {
  if (!rest.length) return {};
  let a: Record<string, unknown> = {};
  if (rest.length === 1 && rest[0]!.trim().startsWith("{")) {
    const v: unknown = JSON.parse(rest[0]!);
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("arguments must be a JSON object");
    a = v as Record<string, unknown>;
  } else {
    for (const w of rest) {
      const at = w.indexOf("=");
      if (at < 1) throw new Error(`"${w}" isn't name=value or a JSON object`);
      const raw = w.slice(at + 1);
      try { a[w.slice(0, at)] = JSON.parse(raw); } catch { a[w.slice(0, at)] = raw; }
    }
  }
  for (const [k, v] of Object.entries(a)) if (props[k]?.type === "string" && typeof v !== "string") a[k] = typeof v === "object" ? JSON.stringify(v) : String(v);
  return a;
}

const STATUSES = new Set<string>(["done", "active", "pending"]);
/** At most this many steps are kept. */
const MAX_TODOS = 12;

/** `todos done="…" active="…" pending="…"`'s arguments as a checklist, or what's wrong with them. */
export function todosOf(args: string[]): { todos: Todo[] } | { error: string } {
  const list: Todo[] = [];
  for (const a of args) {
    const at = a.indexOf("=");
    const status = a.slice(0, at);
    if (at < 1 || !STATUSES.has(status)) return { error: `todos: "${a}" isn't done=, active= or pending= followed by the step.` };
    const text = a.slice(at + 1).trim().slice(0, 120);
    if (text) list.push({ text, status: status as TodoStatus });
  }
  if (!list.length) return { error: 'todos done="…" active="…" pending="…" (the whole list, in order), or todos clear.' };
  return { todos: list.slice(0, MAX_TODOS) };
}
