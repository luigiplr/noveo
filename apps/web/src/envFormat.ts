// .env.local's text forms (src/envFile.ts), kept apart so scripts/env-file.test.mjs runs them without a VM.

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

const LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/;

/** KEY=value lines of a plain .env file (quotes taken off; comments and other lines skipped). */
export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = LINE.exec(line);
    if (!m) continue;
    let v = m[2]!;
    if (/^'.*'$/.test(v)) v = v.slice(1, -1);
    else if (/^".*"$/.test(v)) v = v.slice(1, -1).replace(/\\n/g, "\n");
    else v = v.replace(/\s+#.*$/, "");
    out[m[1]!] = v.replace(/\\\$/g, "$");
  }
  return out;
}

/**
 * `text` with each variable set: an existing line is replaced where it stands, a new one is
 * added at the end, and an empty value removes the line. Comments and other lines stay.
 */
export function setEnvText(text: string, vars: Record<string, string>): string {
  const left = new Map(Object.entries(vars));
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  const out = lines.flatMap((line) => {
    const name = LINE.exec(line)?.[1];
    if (!name || !left.has(name)) return [line];
    const value = left.get(name)!;
    left.delete(name);
    return value ? [envLine(name, value)] : [];
  });
  for (const [name, value] of left) if (value) out.push(envLine(name, value));
  return out.length ? `${out.join("\n")}\n` : "";
}
