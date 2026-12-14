// src/wp/connectCore.ts: Noveo Connect's addresses, REST URLs, path checks and push body.
//   node --test scripts/wp-connect.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  apiUrl, classifyProbe, isSafePath, isSiteFolder, normalizeAddress, pairUrl, pushBody, sha256Hex, siteFromApiUrl, SiteError, toBase64, withinFolder,
} from "../src/wp/connectCore.ts";

test("an address becomes the site's home URL", () => {
  assert.equal(normalizeAddress("example.com"), "https://example.com");
  assert.equal(normalizeAddress("  Example.com/  "), "https://example.com");
  assert.equal(normalizeAddress("http://example.com/blog/wp-admin/plugins.php?x=1#y"), "http://example.com/blog");
  assert.equal(normalizeAddress("https://example.com/wp-login.php"), "https://example.com");
  assert.equal(normalizeAddress("example.com:8080/site/"), "https://example.com:8080/site");
});

test("anything that isn't a web address is refused", () => {
  for (const bad of ["", "   ", "ftp://example.com", "https://user:pw@example.com", "javascript:alert(1)", "http://"]) {
    assert.throws(() => normalizeAddress(bad), (e) => e instanceof SiteError && e.code === "not-wordpress", bad);
  }
});

test("REST URLs in both styles", () => {
  assert.equal(apiUrl("https://e.com", "pretty", "/info"), "https://e.com/wp-json/noveo/v1/info");
  assert.equal(apiUrl("https://e.com/blog", "pretty", "/export/files", { uploads: "1" }), "https://e.com/blog/wp-json/noveo/v1/export/files?uploads=1");
  const q = new URL(apiUrl("https://e.com/blog", "query", "/export/files", { uploads: "0" }));
  assert.equal(q.pathname, "/blog/");
  assert.equal(q.searchParams.get("rest_route"), "/noveo/v1/export/files");
  assert.equal(q.searchParams.get("uploads"), "0");
});

test("the site after a redirect", () => {
  assert.equal(siteFromApiUrl("https://www.e.com/blog/wp-json/noveo/v1/info", "pretty"), "https://www.e.com/blog");
  assert.equal(siteFromApiUrl("https://e.com/?rest_route=/noveo/v1/info", "query"), "https://e.com");
  assert.equal(siteFromApiUrl("https://e.com/blog/index.php?rest_route=/noveo/v1/info", "query"), "https://e.com/blog");
});

test("the pairing page carries only the challenge, never the secret", async () => {
  const challenge = await sha256Hex("secret");
  assert.equal(challenge, "2bb80d537b1da3e38bd30361aa855686bde0eacd7162fef6a25fe97bf527a25b");
  const u = new URL(pairUrl("https://e.com/blog", { origin: "https://noveo.dev", nonce: "state_123", challenge }));
  assert.equal(u.pathname, "/blog/wp-admin/tools.php");
  assert.deepEqual(Object.fromEntries(u.searchParams), { page: "noveo-connect", pair: "1", origin: "https://noveo.dev", nonce: "state_123", challenge });
});

test("the probe tells the plugin from WordPress from anything else", () => {
  assert.equal(classifyProbe({ code: "noveo_unauthorized", message: "…" }), "plugin");
  assert.equal(classifyProbe({ code: "rest_no_route" }), "wordpress");
  assert.equal(classifyProbe({ code: "not_found" }), "other");
  assert.equal(classifyProbe(null), "other");
  assert.equal(classifyProbe("<html>"), "other");
});

test("only plugin and theme folders, not Noveo Connect itself", () => {
  for (const ok of ["plugins/my-plugin", "themes/twentytwentyfive", "plugins/a.b_c"]) assert.ok(isSiteFolder(ok), ok);
  for (const bad of ["plugins", "plugins/", "uploads/x", "plugins/a/b", "plugins/..", "plugins/.hidden", "../plugins/x", "plugins/noveo-connect", "/plugins/x"]) {
    assert.ok(!isSiteFolder(bad), bad);
  }
});

test("paths can't leave their folder", () => {
  for (const ok of ["a.php", "inc/b.php", "assets/x y.css", ".gitignore"]) assert.ok(isSafePath(ok), ok);
  for (const bad of ["", "/etc/passwd", "../x", "a/../../x", "a/./b", "a//b", "a/", "C:/x", "a\\b", "a\0b"]) assert.ok(!isSafePath(bad), JSON.stringify(bad));
});

test("withinFolder narrows wp-content paths to one folder", () => {
  const d = new Uint8Array([1]);
  const got = withinFolder("plugins/a", [{ path: "plugins/a/a.php", data: d }, { path: "plugins/ab/x.php", data: d }, { path: "themes/a/style.css", data: d }]);
  assert.deepEqual(got.map((f) => f.path), ["a.php"]);
});

test("base64 in pieces matches Node's for every length around a piece boundary", () => {
  const big = new Uint8Array(3 * 8192 * 2 + 7).map((_, i) => (i * 31) & 255);
  for (const n of [0, 1, 2, 3, 24575, 24576, 24577, big.length]) {
    const bytes = big.subarray(0, n);
    assert.equal(toBase64(bytes), Buffer.from(bytes).toString("base64"), String(n));
  }
});

test("the push body", () => {
  const body = JSON.parse(pushBody("plugins/a", [{ path: "a.php", data: new TextEncoder().encode("<?php") }], ["old.php"]));
  assert.deepEqual(body, { folder: "plugins/a", write: [{ path: "a.php", data: "PD9waHA=" }], remove: ["old.php"] });
  assert.throws(() => pushBody("uploads", [], []), SiteError);
  assert.throws(() => pushBody("plugins/a", [{ path: "../b.php", data: new Uint8Array() }], []), SiteError);
  assert.throws(() => pushBody("plugins/a", [], ["/etc/passwd"]), SiteError);
});
