// Server code patterns that often mean a hole: data written with no check of who's asking,
// raw HTML from user input, SQL pasted together from strings, CORS open to every site with
// cookies. Static analysis in a tab has no type information, so these are regex heuristics
// tuned to stay quiet on the safe forms (tagged sql`` templates, JSON-LD, an auth call anywhere
// in the file) and worded as "may", never as proof. eslint-plugin-security and semgrep's rules
// need Node or a native binary. Pure, for `node --test`.
import type { Finding, SourceText } from "./types";

const CODE = /\.(m?[jt]sx?|cjs)$/;
const TESTISH = /(^|\/)(__tests__|__mocks__|tests?|fixtures?|e2e|scripts|migrations)\/|\.(test|spec|stories|d)\.[^/]+$/;
const lineAt = (text: string, index: number) => text.slice(0, index).split("\n").length;

// --- writes without an auth check -------------------------------------------------------------

const WRITE_METHOD = /export\s+(?:async\s+)?function\s+(POST|PUT|PATCH|DELETE)\b|export\s+const\s+(POST|PUT|PATCH|DELETE)\b/g;
const WRITES = [
  /\.from\(\s*["'`][^"'`]+["'`]\s*\)\s*\.\s*(?:insert|update|upsert|delete)\s*\(/, // Supabase
  /\b(?:db|tx|prisma|drizzle|knex|pool|client|supabase|admin|collection|model)\b[\w.]*\.(?:insert|update|upsert|delete|create|createMany|updateMany|deleteMany|insertOne|insertMany|updateOne|deleteOne|replaceOne|findOneAndUpdate|findOneAndDelete)\s*\(/,
  /\b(?:INSERT\s+INTO|UPDATE\s+["\w.]+\s+SET|DELETE\s+FROM)\b/i,
  /\bwriteFile(?:Sync)?\s*\(/,
  /\b(?:kv|redis)\.(?:set|del|hset|incr|lpush|rpush)\s*\(/,
];
const AUTH = /\b(?:auth|getServerSession|getSession|getUser|getClaims|currentUser|getAuth|requireUser|requireAuth|requireAdmin|requireSession|verifySession|validateRequest|withAuth|isAuthenticated|checkAuth|ensureAuth|session|clerk|lucia|jwtVerify|verifyToken|verifyJwt|verifyIdToken|constructEvent|verifySignature|verifyWebhook|signature|authorization|bearer|x-api-key|apiKey|turnstile|recaptcha|hcaptcha|ratelimit|rateLimit)\b/i;
const USE_SERVER = /["']use server["']/;

/** "/api/todos/[id]" for app/api/todos/[id]/route.ts; null when it isn't a route handler. */
export function routeOf(path: string): string | null {
  const p = path.replace(/^src\//, "");
  const app = p.match(/^app\/(.*?)\/?route\.(?:m?[jt]sx?)$/);
  if (app) return "/" + app[1].split("/").filter((s) => s && !/^\(.*\)$/.test(s) && !s.startsWith("@")).join("/");
  const api = p.match(/^pages\/(api\/.*?)(?:\/index)?\.(?:m?[jt]sx?)$/);
  return api ? "/" + api[1] : null;
}

export function authFindings(files: SourceText[]): Finding[] {
  const out: Finding[] = [];
  for (const f of files) {
    if (!CODE.test(f.path) || TESTISH.test(f.path)) continue;
    const route = routeOf(f.path);
    const action = USE_SERVER.exec(f.text);
    if (!route && !action) continue;
    if (!WRITES.some((re) => re.test(f.text)) || AUTH.test(f.text)) continue;
    const fix = "If only signed-in people (or the owner) should be able to do this, check the session at the start and return 401 when there is none; if it's meant to be public, add rate limiting or a captcha. Tell me which you chose.";
    if (route) {
      const methods = [...f.text.matchAll(WRITE_METHOD)];
      // The Pages Router has one handler for every method.
      if (!methods.length && !route.startsWith("/api/")) continue;
      if (!methods.length && !/export\s+default/.test(f.text)) continue;
      const first = methods[0];
      const verbs = [...new Set(methods.map((m) => m[1] ?? m[2]))].join(", ");
      out.push({
        check: "auth", level: "should", file: f.path, line: first ? lineAt(f.text, first.index) : 1,
        title: `${verbs || "The handler at"} ${route} may let anyone change data`,
        detail: "It writes data and nothing in the file checks who's asking, so anyone who finds the URL can call it. Ignore this if it's meant to be public, like a contact form.",
        fix: `In ${f.path}: ${fix}`,
      });
    } else if (action) {
      out.push({
        check: "auth", level: "should", file: f.path, line: lineAt(f.text, action.index),
        title: "A server action may let anyone change data",
        detail: "Server actions can be called by anyone with a POST request, not only from your form. This one writes data and nothing in the file checks who's asking.",
        fix: `In ${f.path}: ${fix}`,
      });
    }
  }
  return out;
}

// --- raw HTML ---------------------------------------------------------------------------------

const RAW_HTML = /dangerouslySetInnerHTML\s*=\s*\{\s*\{\s*__html\s*:\s*/g;
const SAFE_HTML = /^(?:["'][^"']*["']|`[^`$]*`|JSON\.stringify\(|DOMPurify\.sanitize\(|\w*[sS]anitize\w*\(|purify\w*\(|xss\(|escape\w*\(|\w+Svg\b|svg\b|icon\b)/;
const USER_INPUT = /\b(?:searchParams|params|query|body|formData|req|request|input|userInput|comment|comments|bio|message|messages|reply|review)\b/;

export function htmlFindings(files: SourceText[]): Finding[] {
  const out: Finding[] = [];
  for (const f of files) {
    if (!CODE.test(f.path) || TESTISH.test(f.path)) continue;
    for (const m of f.text.matchAll(RAW_HTML)) {
      const at = m.index + m[0].length;
      const end = f.text.indexOf("}}", at);
      const expr = f.text.slice(at, end < 0 ? at + 200 : Math.min(end, at + 200)).trim();
      if (SAFE_HTML.test(expr)) continue;
      // Constants, markup the app made and highlighter output are left alone: few false alarms.
      if (!USER_INPUT.test(expr)) continue;
      out.push({
        check: "html", level: "should", file: f.path, line: lineAt(f.text, m.index),
        title: "User input is put into the page as HTML",
        detail: "Someone could send a <script> that runs for every visitor who sees it (cross-site scripting).",
        fix: `In ${f.path}, render the text as plain JSX instead of dangerouslySetInnerHTML, or clean it with isomorphic-dompurify (DOMPurify.sanitize) first.`,
      });
    }
  }
  return out;
}

// --- SQL from strings -------------------------------------------------------------------------

// An untagged template that starts with SQL and interpolates: sql`…${x}` (a tag) is safe.
const SQL_TEMPLATE = /(?<![\w$)\].])`\s*(?:SELECT|INSERT|UPDATE|DELETE|WITH)\b[^`]*?\$\{/gi;
/** A statement, not English that starts with "Delete" or "Update". */
const SQL_SHAPE = /\bSELECT\b[\s\S]*?\bFROM\b|\bINSERT\s+INTO\b|\bUPDATE\s+[\w."$\{\}]+\s+SET\b|\bDELETE\s+FROM\b/i;
const SQL_CONCAT = /(["'])\s*(?:SELECT|INSERT|UPDATE|DELETE)\b(?:(?!\1)[^\\\n]|\\.)*\1\s*\+\s*[\w(]/gi;
const RAW_CALL = /\b(?:\$queryRawUnsafe|\$executeRawUnsafe|sql\.raw|\.unsafe)\s*\(\s*(?!["'`][^"'`$]*["'`]\s*[,)])/g;

/** What goes into the SQL: a template's ${…} parts, or the rest of the line. */
function pasted(text: string, at: number, template: boolean): string {
  const eol = text.indexOf("\n", at);
  if (!template) return text.slice(at, eol < 0 ? undefined : eol);
  const start = text.indexOf("`", at);
  const end = text.indexOf("`", start + 1);
  return [...text.slice(start, end < 0 ? start + 400 : end).matchAll(/\$\{([^}]*)\}/g)].map((m) => m[1]).join(" ");
}

export function sqlFindings(files: SourceText[]): Finding[] {
  const out: Finding[] = [];
  for (const f of files) {
    if (!CODE.test(f.path) || TESTISH.test(f.path)) continue;
    const lines = new Set<number>();
    for (const re of [SQL_TEMPLATE, SQL_CONCAT, RAW_CALL]) {
      for (const m of f.text.matchAll(re)) {
        if (re === SQL_TEMPLATE) {
          const end = f.text.indexOf("`", m.index + 1);
          if (!SQL_SHAPE.test(f.text.slice(m.index, end < 0 ? undefined : end))) continue;
        } else if (re === SQL_CONCAT && !SQL_SHAPE.test(m[0])) continue;
        const line = lineAt(f.text, m.index);
        if (lines.has(line)) continue;
        lines.add(line);
        const user = USER_INPUT.test(pasted(f.text, m.index, re === SQL_TEMPLATE));
        out.push({
          check: "sql", level: user ? "must" : "should", file: f.path, line,
          title: user ? "SQL built from what a visitor sends" : "SQL built from a string",
          detail: "A value pasted into SQL can change the query itself (SQL injection) and read or delete any data. Values belong in parameters.",
          fix: `In ${f.path}:${line}, pass the values as query parameters ($1, ?) or use a tagged sql\`\` template, never string pasting.`,
        });
      }
    }
  }
  return out;
}

// --- CORS -------------------------------------------------------------------------------------

const STAR = /Access-Control-Allow-Origin["']?\s*[,:]\s*["']\*["']|\borigin\s*:\s*["']\*["']/gi;
const REFLECT = /Access-Control-Allow-Origin["']?\s*[,:]\s*(?!["'])[\w.?()[\]"' ]*origin\b|\borigin\s*:\s*true\b/gi;
const CREDS = /Access-Control-Allow-Credentials["']?\s*[,:]\s*["']?true|\bcredentials\s*:\s*true\b/i;
const ALLOWLIST = /\.includes\(\s*origin|\.has\(\s*origin|allowed\w*Origins?|ALLOWED_ORIGINS?|origin\s*===/i;

export function corsFindings(files: SourceText[]): Finding[] {
  const out: Finding[] = [];
  for (const f of files) {
    if (!(CODE.test(f.path) || /(^|\/)vercel\.json$/.test(f.path)) || TESTISH.test(f.path) || !CREDS.test(f.text)) continue;
    const star = STAR.exec(f.text);
    STAR.lastIndex = 0;
    const reflect = ALLOWLIST.test(f.text) ? null : REFLECT.exec(f.text);
    REFLECT.lastIndex = 0;
    const m = reflect ?? star;
    if (!m) continue;
    out.push({
      check: "cors", level: "should", file: f.path, line: lineAt(f.text, m.index),
      title: reflect ? "CORS lets any site in, with cookies" : "CORS is open to every site, with cookies",
      detail: reflect
        ? "It echoes back whatever site is asking and allows credentials, so any website can act as your signed-in visitors and read the answers."
        : "Browsers refuse * together with credentials, and the usual workaround, echoing the request's origin, lets any website act as your signed-in visitors.",
      fix: `In ${f.path}, allow only your own origins (a fixed list) when credentials are on, or turn credentials off for a public API.`,
    });
  }
  return out;
}

export const codeFindings = (files: SourceText[]): Finding[] => [...authFindings(files), ...htmlFindings(files), ...sqlFindings(files), ...corsFindings(files)];
