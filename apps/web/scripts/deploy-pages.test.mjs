// Cloudflare's page-numbered lists (src/deploy/pages.ts): every item once, and an end even when
// the API answers a page past the last with the last one again.   node --test scripts/deploy-pages.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { allPages } from "../src/deploy/pages.ts";

const ids = (n, from = 0) => Array.from({ length: n }, (_, i) => ({ id: `a${from + i}` }));

test("a page past the last that repeats it ends the list (Cloudflare, an account-owned token)", async () => {
  let asked = 0;
  const got = await allPages(async (page) => { asked++; return { result: [{ id: "only" }], result_info: { page, total_pages: 1 } }; }, (a) => a.id, 1);
  assert.deepEqual(got, [{ id: "only" }]);
  assert.equal(asked, 1);
  // Without total_pages, a page with nothing new ends it.
  asked = 0;
  assert.equal((await allPages(async () => { asked++; return { result: [{ id: "only" }] }; }, (a) => a.id, 1)).length, 1);
  assert.equal(asked, 2);
});

test("full pages are followed to the end, and a cap stops a list that never ends", async () => {
  const got = await allPages(async (page, per) => ({ result: page <= 2 ? ids(per, (page - 1) * per) : ids(3, 2 * per), result_info: { total_pages: 3 } }), (a) => a.id, 2);
  assert.deepEqual(got.map((a) => a.id), ["a0", "a1", "a2", "a3", "a4", "a5", "a6"]);
  let asked = 0;
  await allPages(async (page) => { asked++; return { result: ids(2, page * 2) }; }, (a) => a.id, 2, 5);
  assert.equal(asked, 5);
});
