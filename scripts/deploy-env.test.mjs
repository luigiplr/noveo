// What a deploy sends as each host's variables, from the project's secrets (src/deploy/envVars.ts).
//   node --test scripts/deploy-env.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildEnv, cloudflareBindings, envSummary, mergeDeployEnv, railwayVariables, shellEnv, vercelEnvBodies } from "../src/deploy/envVars.ts";

const SUPABASE = { NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "eyJanon" };
const NEON = "postgres://u:pw@ep-1.neon.tech/db";

test("the project's secrets are sent; Deploy's field fills DATABASE_URL only when they have none", () => {
  assert.deepEqual(mergeDeployEnv(SUPABASE), { env: SUPABASE, databaseFrom: null, fieldOverridden: false });
  assert.deepEqual(mergeDeployEnv(SUPABASE, NEON), { env: { ...SUPABASE, DATABASE_URL: NEON }, databaseFrom: "field", fieldOverridden: false });
  assert.deepEqual(mergeDeployEnv({ DATABASE_URL: NEON }, "postgres://other/db"), { env: { DATABASE_URL: NEON }, databaseFrom: "secrets", fieldOverridden: true });
  assert.equal(mergeDeployEnv({ DATABASE_URL: NEON }, NEON).fieldOverridden, false);
  assert.deepEqual(mergeDeployEnv(undefined, "  "), { env: {}, databaseFrom: null, fieldOverridden: false });
});

test("empty values and names that aren't variables are left out", () => {
  assert.deepEqual(mergeDeployEnv({ EMPTY: "", "bad-name": "x", lower: "y", OK_1: "z" }).env, { OK_1: "z" });
});

test("Vercel: one encrypted project env each, for production and preview", () => {
  assert.deepEqual(vercelEnvBodies({ ...SUPABASE, DATABASE_URL: NEON }), [
    { key: "DATABASE_URL", value: NEON, type: "encrypted", target: ["production", "preview"] },
    { key: "NEXT_PUBLIC_SUPABASE_ANON_KEY", value: "eyJanon", type: "encrypted", target: ["production", "preview"] },
    { key: "NEXT_PUBLIC_SUPABASE_URL", value: "https://abc.supabase.co", type: "encrypted", target: ["production", "preview"] },
  ]);
});

test("Cloudflare: NEXT_PUBLIC_* as plain vars, the rest as secrets", () => {
  assert.deepEqual(cloudflareBindings({ ...SUPABASE, DATABASE_URL: NEON }), [
    { type: "secret_text", name: "DATABASE_URL", text: NEON },
    { type: "plain_text", name: "NEXT_PUBLIC_SUPABASE_ANON_KEY", text: "eyJanon" },
    { type: "plain_text", name: "NEXT_PUBLIC_SUPABASE_URL", text: "https://abc.supabase.co" },
  ]);
});

test("Railway: the service's variables, as a map", () => {
  assert.deepEqual(railwayVariables({ ...SUPABASE, DATABASE_URL: NEON }), { DATABASE_URL: NEON, ...SUPABASE });
  assert.deepEqual(railwayVariables({}), {});
});

test("a build in the guest gets only what next build inlines", () => {
  assert.deepEqual(buildEnv({ ...SUPABASE, DATABASE_URL: NEON, OPENAI_API_KEY: "sk-x" }), SUPABASE);
});

test("the build's env file quotes values for sh", () => {
  assert.equal(shellEnv({ NEXT_PUBLIC_A: "it's $HOME" }), "NEXT_PUBLIC_A='it'\\''s $HOME'\n");
  assert.equal(shellEnv({}), "");
});

test("the UI names the variables, never their values", () => {
  assert.equal(envSummary([]), null);
  assert.equal(envSummary(["DATABASE_URL"]), "Sends 1 environment variable: DATABASE_URL");
  const line = envSummary(Object.keys(mergeDeployEnv(SUPABASE).env).sort());
  assert.equal(line, "Sends 2 environment variables: NEXT_PUBLIC_SUPABASE_ANON_KEY, NEXT_PUBLIC_SUPABASE_URL");
  assert.ok(!line.includes("eyJanon"));
});
