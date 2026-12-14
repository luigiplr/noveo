// The security check's scanners on fixtures.   node --test scripts/security.test.mjs
// Fake keys are put together at run time, so this file doesn't look like it holds any.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliases, clientFiles } from "../src/security/client.ts";
import { secretsIn, secretKind } from "../src/security/secrets.ts";
import { envFileFindings, gitignoreFindings, publicEnvFindings, publicEnvInCode, secretFindings } from "../src/security/exposure.ts";
import { authFindings, corsFindings, htmlFindings, routeOf, sqlFindings } from "../src/security/code.ts";
import { compareVersions, depFindings, directDeps, fixedIn, osvFindings, parseLockfile } from "../src/security/deps.ts";
import { lintFindings, policyFindings, supabaseFindings, tableFindings } from "../src/security/supabase.ts";
import { fixMessage, formatReport, summary } from "../src/security/report.ts";

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (role) => [b64({ alg: "HS256", typ: "JWT" }), b64({ iss: "supabase", ref: "abcdefghijklmnopqrst", role, iat: 1700000000, exp: 2000000000 }), "Qm9ndXNTaWduYXR1cmVGb3JUZXN0aW5nT25seTEyMzQ"].join(".");
const STRIPE = ["sk", "live", "51Hq8RkLx2b7Yt0Pz3mNc4Vw9Q"].join("_");
const GITHUB = ["ghp", "R8b2Kx7Lm4Qp9Zt3Wv6Ys1Nc5Hd0Fg2Jk8Mq"].join("_");
const ANON = jwt("anon");
const SERVICE = jwt("service_role");

const files = (o) => Object.entries(o).map(([path, text]) => ({ path, text }));
async function scan(fs) {
  const hits = [];
  for (const f of fs) hits.push(...(await secretsIn(f)));
  return secretFindings(hits, clientFiles(fs));
}

test("a key in a client component, or anything it imports, is a must fix", async () => {
  const f = await scan(files({
    "components/Pay.tsx": `"use client";\nimport { key } from "@/lib/keys";\nexport const Pay = () => key;\n`,
    "lib/keys.ts": `export const key = "${STRIPE}";\n`,
    "app/page.tsx": `export default function Page() { return null; }\n`,
  }));
  assert.equal(f.length, 1);
  assert.equal(f[0].level, "must");
  assert.equal(f[0].file, "lib/keys.ts");
  assert.equal(f[0].line, 1);
  assert.match(f[0].title, /Stripe/);
  assert.match(f[0].detail, /imported by components\/Pay\.tsx/);
});

test("the same key in server code should move to .env.local; in public/ it's a must fix", async () => {
  const f = await scan(files({
    "app/api/pay/route.ts": `import Stripe from "stripe";\nconst s = new Stripe("${STRIPE}");\n`,
    "public/config.js": `window.TOKEN = "${GITHUB}";\n`,
  }));
  const server = f.find((x) => x.file === "app/api/pay/route.ts");
  const pub = f.find((x) => x.file === "public/config.js");
  assert.equal(server.level, "should");
  assert.equal(server.line, 2);
  assert.equal(pub.level, "must");
  assert.match(pub.detail, /public\//);
});

test("Supabase: the anon key is meant to be public; the service role key isn't", async () => {
  const anon = await scan(files({ "lib/supabase.ts": `"use client";\nexport const k = "${ANON}";\n` }));
  assert.deepEqual(anon, []);
  const service = await scan(files({ "lib/supabase.ts": `"use client";\nexport const k = "${SERVICE}";\n` }));
  assert.equal(service.length, 1);
  assert.equal(service[0].level, "must");
  assert.match(service[0].title, /Supabase service role key/);
});

test("placeholders, docs and example values aren't keys", async () => {
  const f = await scan(files({
    "components/A.tsx": `"use client";\nconst k = "${"sk_" + "live_" + "x".repeat(26)}";\nconst db = "postgres://user:password@db.example.com:5432/app";\n`,
    "lib/db.ts": `const url = process.env.DATABASE_URL ?? "postgres://app:s3cretpw@localhost:5432/app";\n`,
    "README.md": "Set OPENAI_API_KEY=your-api-key in .env.local\n",
  }));
  assert.deepEqual(f, []);
});

test("imports: aliases from tsconfig, type imports and server-only stop the walk", () => {
  assert.deepEqual(aliases(`{ // c\n "compilerOptions": { "paths": { "@/*": ["./src/*"], }, } }`), [["@/", "src/"]]);
  const c = clientFiles(files({
    "src/components/A.tsx": `'use client'\nimport type { T } from "@/lib/types";\nimport { db } from "@/lib/db";\nimport { x } from "../lib/x";\n`,
    "src/lib/types.ts": "export type T = 1;",
    "src/lib/db.ts": `import "server-only";\nexport const db = 1;`,
    "src/lib/x.ts": "export const x = 1;",
    "src/app/page.tsx": "export default () => null;",
  }), `{"compilerOptions":{"paths":{"@/*":["./src/*"]}}}`);
  assert.deepEqual([...c.keys()].sort(), ["src/components/A.tsx", "src/lib/x.ts"]);
});

test("NEXT_PUBLIC_ variables: secret names or values are a must fix, public ones pass", async () => {
  const f = await publicEnvFindings({
    NEXT_PUBLIC_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON,
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_live_51Hq8RkLx2b7Yt0Pz3mNc4Vw9Q",
    NEXT_PUBLIC_STRIPE_SECRET_KEY: "anything",
    NEXT_PUBLIC_PAYMENTS: STRIPE,
    STRIPE_SECRET_KEY: STRIPE,
  }, secretKind);
  assert.deepEqual(f.map((x) => x.title.split(" ")[0]).sort(), ["NEXT_PUBLIC_PAYMENTS", "NEXT_PUBLIC_STRIPE_SECRET_KEY"]);
  assert.ok(f.every((x) => x.level === "must"));
  const code = publicEnvInCode(files({ "lib/a.ts": "const a = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;\nconst b = process.env.NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY;\n" }));
  assert.equal(code.length, 1);
  assert.equal(code[0].line, 2);
});

test(".env files: a secret Git would commit is a must fix; ignored files and samples pass", async () => {
  const env = files({ ".env": `NEXT_PUBLIC_SITE_NAME=Shop\nSTRIPE_SECRET_KEY=${STRIPE}\n`, ".env.example": `STRIPE_SECRET_KEY=${"sk_" + "live_"}your-key\nAPI_TOKEN=changeme\n` });
  const open = await envFileFindings(env, "node_modules\n.env*.local\n", secretKind);
  assert.equal(open.length, 1);
  assert.equal(open[0].file, ".env");
  assert.equal(open[0].line, 2);
  assert.deepEqual(await envFileFindings(env, ".env\n", secretKind), []);
  assert.deepEqual(await envFileFindings(files({ ".env": "NEXT_PUBLIC_SITE_NAME=Shop\nPORT=3000\n" }), null, secretKind), []);
  assert.deepEqual(gitignoreFindings(".env*.local\n"), []);
  assert.equal(gitignoreFindings("node_modules\n")[0].level, "note");
});

test("route handlers and server actions that write without an auth check", () => {
  assert.equal(routeOf("src/app/(shop)/api/todos/[id]/route.ts"), "/api/todos/[id]");
  assert.equal(routeOf("pages/api/hello.js"), "/api/hello");
  const f = authFindings(files({
    "app/api/todos/route.ts": `import { db } from "@/lib/db";\nexport async function GET() {}\nexport async function POST(req: Request) {\n  await db.insert(todos).values(await req.json());\n}\n`,
    "app/api/notes/route.ts": `import { auth } from "@/auth";\nexport async function DELETE() { const s = await auth(); await db.delete(notes); }\n`,
    "app/api/read/route.ts": `export async function GET() { return Response.json(await db.select().from(t)); }\n`,
    "app/actions.ts": `"use server";\nexport async function add(f: FormData) { await supabase.from("posts").insert({ body: f.get("b") }); }\n`,
    "app/guarded.ts": `"use server";\nexport async function add() { const { data } = await supabase.auth.getUser(); await supabase.from("posts").insert({}); }\n`,
  }));
  assert.deepEqual(f.map((x) => [x.file, x.line, x.level]), [["app/api/todos/route.ts", 3, "should"], ["app/actions.ts", 1, "should"]]);
  assert.match(f[0].title, /^POST \/api\/todos may let anyone change data$/);
});

test("raw HTML: user input is flagged, JSON-LD and sanitized HTML aren't", () => {
  const f = htmlFindings(files({
    "app/page.tsx": `<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />\n<div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(html) }} />\n<div dangerouslySetInnerHTML={{ __html: searchParams.q }} />\n<style dangerouslySetInnerHTML={{ __html: CSS }} /><code dangerouslySetInnerHTML={{ __html: highlighted }} />\n`,
  }));
  assert.deepEqual(f.map((x) => [x.line, x.level]), [[3, "should"]]);
});

test("SQL: tagged templates and parameters pass; pasted values don't", () => {
  const f = sqlFindings(files({
    "lib/a.ts": [
      "await sql`SELECT * FROM users WHERE id = ${id}`;",
      "await pool.query('SELECT * FROM users WHERE id = $1', [id]);",
      "await pool.query(`SELECT * FROM users WHERE id = ${id}`);",
      "await pool.query(`DELETE FROM posts WHERE id = ${searchParams.get('id')}`);",
      `await db.execute("SELECT * FROM t WHERE name = '" + name + "'");`,
      "const label = `Delete ${p.name}`; const tip = `Update ${pkg} to ${v}`;",
    ].join("\n"),
  }));
  assert.deepEqual(f.map((x) => [x.line, x.level]), [[3, "should"], [4, "must"], [5, "should"]]);
});

test("CORS: echoing the origin with credentials is flagged; a fixed list or no credentials passes", () => {
  const bad = corsFindings(files({ "middleware.ts": `res.headers.set("Access-Control-Allow-Origin", req.headers.get("origin") ?? "");\nres.headers.set("Access-Control-Allow-Credentials", "true");\n` }));
  assert.equal(bad.length, 1);
  assert.equal(bad[0].line, 1);
  assert.deepEqual(corsFindings(files({ "app/api/x/route.ts": `headers: { "Access-Control-Allow-Origin": "*" }` })), []);
  assert.deepEqual(corsFindings(files({ "middleware.ts": `if (ALLOWED_ORIGINS.includes(origin)) res.headers.set("Access-Control-Allow-Origin", origin);\nres.headers.set("Access-Control-Allow-Credentials", "true");` })), []);
});

test("lockfiles: pnpm, bun, npm and yarn", () => {
  const pnpm = parseLockfile("pnpm-lock.yaml", "lockfileVersion: '9.0'\n\npackages:\n\n  next@14.1.0:\n    resolution: {}\n\n  '@supabase/ssr@0.5.2(@supabase/supabase-js@2.45.0)':\n    resolution: {}\n");
  assert.deepEqual(pnpm, [{ name: "next", version: "14.1.0" }, { name: "@supabase/ssr", version: "0.5.2" }]);
  const bun = parseLockfile("bun.lock", `{\n  "packages": {\n    "next": ["next@15.1.0", "", {}, "sha512-x"],\n    "@types/node": ["@types/node@22.1.0", "", {}, "sha512-y"],\n    "app": ["app@workspace:."],\n  }\n}`);
  assert.deepEqual(bun, [{ name: "next", version: "15.1.0" }, { name: "@types/node", version: "22.1.0" }]);
  const npm = parseLockfile("package-lock.json", JSON.stringify({ packages: { "": { name: "app" }, "node_modules/react": { version: "19.0.0" }, "node_modules/a/node_modules/@x/y": { version: "1.2.3" } } }));
  assert.deepEqual(npm, [{ name: "react", version: "19.0.0" }, { name: "@x/y", version: "1.2.3" }]);
  const yarn = parseLockfile("yarn.lock", `"lodash@^4.17.0":\n  version "4.17.20"\n`);
  assert.deepEqual(yarn, [{ name: "lodash", version: "4.17.20" }]);
  assert.deepEqual([...directDeps(`{\n  "dependencies": {\n    "next": "14.1.0"\n  }\n}`)], [["next", 3]]);
});

const vuln = (id, severity, ranges, extra = {}) => ({ id, summary: `Problem ${id}`, aliases: [`CVE-2025-${id.length}000`], database_specific: { severity }, affected: [{ package: { name: "next", ecosystem: "npm" }, ranges: [{ type: "SEMVER", events: ranges }] }], ...extra });

test("OSV: one finding per package, its worst advisory and the version that fixes all", async () => {
  assert.equal(compareVersions("14.2.25", "14.10.0"), -1);
  assert.equal(compareVersions("15.0.0", "15.0.0-canary.1"), 1);
  const pkg = { name: "next", version: "14.1.0" };
  const v1 = vuln("GHSA-a", "CRITICAL", [{ introduced: "0" }, { fixed: "13.5.9" }, { introduced: "14.0.0" }, { fixed: "14.2.25" }]);
  const v2 = vuln("GHSA-bb", "MODERATE", [{ introduced: "14.0.0" }, { fixed: "14.2.30" }]);
  assert.equal(fixedIn(v1, pkg), "14.2.25");
  const f = depFindings([pkg, { name: "ms", version: "2.0.0" }], [[v1, v2, vuln("GHSA-w", "HIGH", [], { withdrawn: "2025-01-01" })], []], new Map([["next", 12]]));
  assert.equal(f.length, 1);
  assert.equal(f[0].level, "must");
  assert.equal(f[0].file, "package.json");
  assert.equal(f[0].line, 12);
  assert.match(f[0].title, /next 14\.1\.0 has 2 known vulnerabilities/);
  assert.match(f[0].detail, /critical.*Fixed in 14\.2\.30\./);
  // A transitive package is at most a should fix.
  assert.equal(depFindings([pkg], [[v1]], new Map())[0].level, "should");

  const calls = [];
  const net = async (url, init) => {
    calls.push(url);
    if (url.endsWith("/querybatch")) return Response.json({ results: [{ vulns: [{ id: "GHSA-a" }] }] });
    return Response.json(v1);
  };
  const live = await osvFindings([pkg], new Map([["next", 3]]), net);
  assert.equal(live[0].level, "must");
  assert.deepEqual(calls, ["https://api.osv.dev/v1/querybatch", "https://api.osv.dev/v1/vulns/GHSA-a"]);
});

test("Supabase: RLS off where the anon key reaches, always-true write policies, the advisor's errors", async () => {
  const t = tableFindings([
    { name: "todos", rls: false, anon_read: true, anon_write: true, signed_in: true },
    { name: "internal", rls: false, anon_read: false, anon_write: false, signed_in: false },
    { name: "posts", rls: true, anon_read: true, anon_write: true, signed_in: true },
  ]);
  assert.deepEqual(t.map((x) => [x.title, x.level]), [["Anyone can read and change the todos table", "must"]]);
  const p = policyFindings([
    { table: "posts", name: "anyone edits", cmd: "UPDATE", roles: "{public}", qual: "true", with_check: null, permissive: "PERMISSIVE" },
    { table: "posts", name: "public read", cmd: "SELECT", roles: ["anon", "authenticated"], qual: "true", with_check: null, permissive: "PERMISSIVE" },
    { table: "posts", name: "own rows", cmd: "ALL", roles: ["authenticated"], qual: "(auth.uid() = user_id)", with_check: "(auth.uid() = user_id)", permissive: "PERMISSIVE" },
    { table: "signups", name: "join", cmd: "INSERT", roles: ["authenticated"], qual: null, with_check: "true", permissive: "PERMISSIVE" },
  ]);
  assert.deepEqual(p.map((x) => x.level), ["must", "note", "should"]);
  const l = lintFindings([
    { name: "rls_disabled_in_public", level: "ERROR", categories: ["SECURITY"] },
    { name: "security_definer_view", title: "Security Definer View", level: "ERROR", categories: ["SECURITY"], detail: "View \\`public.v\\` is defined with SECURITY DEFINER", metadata: { schema: "public", name: "v" } },
    { name: "function_search_path_mutable", level: "WARN", categories: ["SECURITY"] },
  ]);
  assert.deepEqual(l.map((x) => x.title), ["Security Definer View"]);
  assert.match(l[0].detail, /`public\.v`/);
  const r = await supabaseFindings(async () => [], async () => { throw new Error("404"); });
  assert.deepEqual(r, { findings: [], advisor: false });
});

test("the report: counts, the agent's text and the fix message", () => {
  const findings = [
    { check: "secret", level: "should", title: "Key written into the code", detail: "d", file: "lib/a.ts", line: 2, fix: "f" },
    { check: "secret", level: "must", title: "Key in browser code", detail: "d", file: "components/A.tsx", line: 4, fix: "f" },
  ];
  const report = { findings, ran: ["files"], skipped: ["dependencies, since there's no lockfile"], files: 3, at: 0 };
  assert.equal(summary(report), "1 must fix, 1 should fix");
  assert.equal(summary({ ...report, findings: [] }), null);
  const text = formatReport(report);
  assert.match(text, /^Security check: 1 must fix, 1 should fix\.\n\n- \[must fix\] Key in browser code \(components\/A\.tsx:4\)/);
  assert.match(text, /Not checked: dependencies, since there's no lockfile\./);
  const m = fixMessage(findings);
  assert.equal(m.text, "Fix these 2 security issues.");
  assert.match(m.files[0].text, /^\[Must fix\] Key in browser code \(components\/A\.tsx:4\)/);
});
