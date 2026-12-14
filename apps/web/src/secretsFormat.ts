// The secrets' text forms (src/secrets.ts), kept apart so scripts/secrets.test.mjs runs them without a VM.

/** The IndexedDB key (src/ui/kv) of a project's secrets; deploys read it too (src/deploy/env.ts). */
export const secretsKey = (project: string) => `secrets.${project}`;

/**
 * A dotenv line as Next.js reads it (@next/env: dotenv, then dotenv-expand). `$` is escaped so
 * dotenv-expand doesn't take it for a variable; single quotes keep the rest literal, and a value
 * with a newline or a single quote goes in double quotes, where dotenv turns \n into a newline.
 */
export function envLine(name: string, value: string): string {
  const v = value.replace(/\$/g, "\\$");
  if (!/['\r\n]/.test(value)) return `${name}='${v}'`;
  return `${name}="${v.replace(/\r?\n/g, "\\n")}"`;
}

/** `text` with each value (longest first) replaced by a marker. */
export function redactWith(values: string[], text: string): string {
  for (const v of values) if (text.includes(v)) text = text.split(v).join("[secret]");
  return text;
}

/** KEY=value lines of a plain .env file (quotes taken off; comments and other lines skipped). */
export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]{0,63})\s*=\s*(.*?)\s*$/.exec(line);
    if (!m) continue;
    let v = m[2]!;
    if (/^'.*'$/.test(v)) v = v.slice(1, -1);
    else if (/^".*"$/.test(v)) v = v.slice(1, -1).replace(/\\n/g, "\n");
    else v = v.replace(/\s+#.*$/, "");
    out[m[1]!] = v.replace(/\\\$/g, "$");
  }
  return out;
}
