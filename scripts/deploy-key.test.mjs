// Keep in sync redeploys when the files or the live app's variables change (src/deploy/store.ts).
//   node --test scripts/deploy-key.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { deployKey } from "../src/deploy/store.ts";

const FP = "d41d8cd98f00b204e9800998ecf8427e";

test("the files alone are the key when no variables are set", async () => {
  assert.equal(await deployKey(FP, {}), FP);
});

test("a new database URL makes a new key, and the URL isn't in it", async () => {
  const a = await deployKey(FP, { DATABASE_URL: "postgres://u:secret@a.example/db" });
  const b = await deployKey(FP, { DATABASE_URL: "postgres://u:secret@b.example/db" });
  assert.notEqual(a, b);
  assert.equal(a, await deployKey(FP, { DATABASE_URL: "postgres://u:secret@a.example/db" }));
  assert.ok(!a.includes("secret") && !a.includes("example"));
});

test("an unknown fingerprint means deploy", async () => {
  assert.equal(await deployKey(undefined, { DATABASE_URL: "postgres://x" }), undefined);
});
