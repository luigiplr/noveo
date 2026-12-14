// src/pkcs8.ts: a PKCS#1 key, as GitHub hands out an app's, becomes PKCS#8 that WebCrypto imports.
//   node --test scripts/pkcs8.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createPublicKey } from "node:crypto";
import { toPkcs8 } from "../src/pkcs8.ts";

test("a PKCS#1 key wraps into the same key as PKCS#8, and WebCrypto signs with it", async () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pkcs1 = privateKey.export({ type: "pkcs1", format: "pem" });
  const want = privateKey.export({ type: "pkcs8", format: "pem" });
  const got = toPkcs8(pkcs1);
  assert.equal(got.replace(/\s+/g, ""), want.replace(/\s+/g, ""));
  const der = Buffer.from(got.replace(/-----[^-]+-----|\s+/g, ""), "base64");
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode("jwt"));
  assert.equal(sig.byteLength, 256);
  assert.ok(createPublicKey(got));
});

test("a PKCS#8 key is left as it is", () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 1024 });
  const pkcs8 = privateKey.export({ type: "pkcs8", format: "pem" });
  assert.equal(toPkcs8(pkcs8), pkcs8.trim());
});
