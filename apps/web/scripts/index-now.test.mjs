// IndexNow's public ownership key. Ailio's shared ailio-indexnow Worker checks this file before
// submitting new or changed sitemap URLs to Bing and the other IndexNow engines.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { INDEXNOW_FILE, INDEXNOW_KEY } from "../src/indexNow.ts";

test("the IndexNow key file serves its key verbatim", async () => {
  assert.match(INDEXNOW_KEY, /^[0-9a-f]{32}$/);
  assert.equal(INDEXNOW_FILE, `${INDEXNOW_KEY}.txt`);
  const body = await readFile(new URL(`../public/${INDEXNOW_FILE}`, import.meta.url), "utf8");
  assert.equal(body.trim(), INDEXNOW_KEY);
});
