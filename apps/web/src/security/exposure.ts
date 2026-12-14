// Where a secret would end up: the browser (a client module, public/, a NEXT_PUBLIC_
// variable), the source, or a .env file Git commits. Pure: the secret detector comes in as an
// argument (./secrets), so this runs under `node --test` with fixtures.
import ignore from "ignore";
import type { SecretHit } from "./secrets";
import type { Finding, SourceText } from "./types";

type Kind = (value: string) => Promise<string | null>;

/** A name that says the value is private. Public-by-design names are excluded first. */
const PUBLIC_NAME = /ANON|PUBLISHABLE|PUBLIC_KEY|SITE_KEY|MEASUREMENT_ID|_DSN$|_URL$/;
const SECRET_NAME = /SECRET|PRIVATE|PASSWORD|PASSWD|SERVICE_ROLE|SERVICE_KEY|ADMIN_KEY|ACCESS_KEY_ID|WEBHOOK_KEY|SIGNING_KEY|_PAT$/;
const secretName = (name: string) => SECRET_NAME.test(name) && !PUBLIC_NAME.test(name);
/** A wider net for a .env file's names, where every name is a variable. */
const LOOSE_SECRET_NAME = /SECRET|PRIVATE|PASSWORD|PASSWD|TOKEN|API_KEY|_KEY$|SERVICE_ROLE|DATABASE_URL|_DSN$/;
const PLACEHOLDER = /^(?:x+|\*+|changeme|change-me|todo|your[-_ ].*|<.*>|\.\.\.|example.*|placeholder|dummy|test|none|null|false|true|0|1)$/i;

const TESTISH = /(^|\/)(__tests__|__mocks__|tests?|fixtures?|e2e|stories)\/|\.(test|spec|stories)\.[^/]+$/;
const DOCS = /\.(md|mdx|txt)$/i;
const isEnvFile = (path: string) => /(^|\/)\.env(\.[\w.-]+)?$/.test(path);
const isSample = (path: string) => /\.env\.(example|sample|template|defaults?)$/.test(path);

/** Provider keys found in files: browser code is a must fix, the rest should move to .env.local. */
export function secretFindings(hits: SecretHit[], client: Map<string, string>): Finding[] {
  return hits.filter((h) => !isEnvFile(h.path)).map((h): Finding => {
    const where = h.path.startsWith("public/") ? "public" : client.has(h.path) ? "client" : "server";
    if (where !== "server") {
      const via = client.get(h.path);
      const why = where === "public"
        ? `Everything in public/ is served as is, so anyone can download ${h.path} and use this key.`
        : via && via !== h.path
          ? `${h.path} is imported by ${via}, which runs in the browser, so anyone can read this key in the page's code.`
          : `${h.path} runs in the browser, so anyone can read this key in the page's code.`;
      return {
        check: "secret", level: "must", file: h.path, line: h.line,
        title: `${h.kind} in browser code`,
        detail: `${why} Treat it as leaked: make a new one with the provider.`,
        fix: `Take the ${h.kind} out of ${h.path}:${h.line}. Use it only in server code (a route handler or server action) through process.env, ask me for the new key with ask_user's secret field, and remind me to revoke the old one.`,
      };
    }
    const sample = TESTISH.test(h.path) || DOCS.test(h.path);
    return {
      check: "secret", level: sample ? "note" : "should", file: h.path, line: h.line,
      title: `${h.kind} written into the code`,
      detail: sample
        ? "It looks like a real key in a test or doc. If it is, it goes wherever the code goes."
        : "It stays on the server, but it goes wherever the code goes: Git, the host, anyone you share the project with.",
      fix: `Move the ${h.kind} in ${h.path}:${h.line} out of the code: read it from process.env and ask me for the value with ask_user's secret field, which keeps it in .env.local.`,
    };
  });
}

/** NEXT_PUBLIC_ variables are copied into the browser's JavaScript at build time. */
export async function publicEnvFindings(env: Record<string, string>, kind: Kind, already = new Set<string>()): Promise<Finding[]> {
  const out: Finding[] = [];
  for (const [name, value] of Object.entries(env)) {
    if (!name.startsWith("NEXT_PUBLIC_") || !value || already.has(name)) continue;
    const k = await kind(value);
    if (!k && !secretName(name)) continue;
    out.push({
      check: "public-env", level: "must",
      title: `${name} is a secret in the browser`,
      detail: `${k ? `Its value is a ${k}. ` : ""}Next.js copies every NEXT_PUBLIC_ variable into the page's JavaScript, where anyone can read it.`,
      fix: `${name} must not be public. Rename it without the NEXT_PUBLIC_ prefix, use it only in server code, update every place that reads it, and ask me to set the renamed secret with ask_user's secret field.`,
    });
  }
  return out;
}

/** Code that reads a NEXT_PUBLIC_ variable whose name says it's private. */
export function publicEnvInCode(files: SourceText[]): Finding[] {
  const out: Finding[] = [];
  const seen = new Set<string>();
  for (const f of files) {
    if (!/\.(m?[jt]sx?|cjs)$/.test(f.path)) continue;
    for (const m of f.text.matchAll(/\bNEXT_PUBLIC_[A-Z0-9_]+/g)) {
      const name = m[0];
      if (!secretName(name) || seen.has(name)) continue;
      seen.add(name);
      out.push({
        check: "public-env", level: "must", file: f.path, line: f.text.slice(0, m.index).split("\n").length,
        title: `${name} would put a secret in the browser`,
        detail: "Next.js copies every NEXT_PUBLIC_ variable into the page's JavaScript, and this name says the value is private.",
        fix: `Rename ${name} without the NEXT_PUBLIC_ prefix and read it only in server code (a route handler or server action).`,
      });
    }
  }
  return out;
}

function envEntries(text: string): { name: string; value: string; line: number }[] {
  const out: { name: string; value: string; line: number }[] = [];
  text.split(/\r?\n/).forEach((l, i) => {
    const m = l.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) return;
    let v = m[2]!.trim();
    const q = v[0];
    if (q === '"' || q === "'") v = v.slice(1, v.indexOf(q, 1) > 0 ? v.indexOf(q, 1) : undefined);
    else v = v.replace(/\s+#.*$/, "");
    out.push({ name: m[1]!, value: v, line: i + 1 });
  });
  return out;
}

/**
 * .env files that Git would commit with a secret in them. Deploys from Noveo leave every .env
 * file out, and shared sessions don't carry them, so Git is where they leak.
 */
export async function envFileFindings(files: SourceText[], gitignore: string | null, kind: Kind): Promise<Finding[]> {
  const ig = ignore().add(gitignore ?? "");
  const out: Finding[] = [];
  for (const f of files) {
    if (!isEnvFile(f.path) || ig.ignores(f.path)) continue;
    let found: { name: string; line: number; what: string } | null = null;
    for (const e of envEntries(f.text)) {
      if (!e.value || PLACEHOLDER.test(e.value)) continue;
      const k = await kind(e.value);
      // A sample file is meant to be committed: only a value that is really a key counts.
      const named = !isSample(f.path) && !e.name.startsWith("NEXT_PUBLIC_") && LOOSE_SECRET_NAME.test(e.name) && e.value.length >= 8;
      if (k || named) { found = { name: e.name, line: e.line, what: k ?? "secret" }; break; }
    }
    if (!found) continue;
    out.push({
      check: "env-file", level: "must", file: f.path, line: found.line,
      title: `${f.path} would be committed`,
      detail: `${found.name} holds a ${found.what}, and .gitignore doesn't cover ${f.path}, so Git keeps it with the project's history. Deploys from here leave .env files out.`,
      fix: `Move the secrets in ${f.path} into the project's secrets (ask me for each with ask_user's secret field, which keeps them in .env.local), delete ${f.path} or keep only placeholders in a .env.example, and add .env* (with !.env.example) to .gitignore.`,
    });
  }
  return out;
}

/** .env.local holds the app's secrets here; a .gitignore that lets it through is worth a look. */
export function gitignoreFindings(gitignore: string | null): Finding[] {
  if (gitignore !== null && ignore().add(gitignore).ignores(".env.local")) return [];
  return [{
    check: "gitignore", level: "note", file: ".gitignore",
    title: gitignore === null ? "No .gitignore" : ".gitignore lets .env.local through",
    detail: "Here .env.local only links to secrets kept in this browser, but a copy of the project elsewhere would commit the real file.",
    fix: "Add .env*.local to .gitignore.",
  }];
}
