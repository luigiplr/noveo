// download_image's transport and file-type checks, without a browser or VM.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchRemoteImage, imageProxyUrl, remoteImageExtension } from "../src/tools/imageAsset.ts";

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
const image = () => new Response(png, { headers: { "content-type": "image/png" } });

test("a direct image does not use the fallback", async () => {
  let fallback = false;
  const result = await fetchRemoteImage("https://images.example/hero", async () => image(), async () => { fallback = true; return image(); });
  assert.equal(fallback, false);
  assert.deepEqual(result.bytes, png);
  assert.equal(result.extension, "png");
});

for (const status of [401, 403]) {
  test(`hotlink HTTP ${status} retries through the extension or Relay without Referer or cookies`, async () => {
    const calls = [];
    const result = await fetchRemoteImage("https://images.example/hero", async (_url, init) => {
      calls.push({ place: "direct", init });
      return new Response("hotlink refused", { status });
    }, async (_url, init) => {
      calls.push({ place: "beyond", init });
      return image();
    });
    assert.deepEqual(calls.map((c) => c.place), ["direct", "beyond"]);
    for (const call of calls) {
      assert.equal(call.init.referrerPolicy, "no-referrer");
      assert.equal(call.init.credentials, "omit");
    }
    assert.deepEqual(result.bytes, png);
  });
}

test("a successful non-image response is not saved as an image", async () => {
  await assert.rejects(fetchRemoteImage("https://images.example/not-an-image", async () => new Response("<html></html>", { headers: { "content-type": "text/html" } }), async () => assert.fail("no fallback")), /not an image/);
});

test("ordinary local downloads refuse oversized files and point massive images to the proxy", async () => {
  const large = new Response(png, { headers: { "content-type": "image/png", "content-length": String(21 * 2 ** 20) } });
  await assert.rejects(fetchRemoteImage("https://images.example/large", async () => large, async () => assert.fail("no fallback")), /over 20 MiB.*preview-image proxy/);
});

test("the optional proxy is same-origin and preserves the remote URL only as a parameter", () => {
  assert.equal(imageProxyUrl("https://images.example/a b.png?x=1"), "/preview-image?url=https%3A%2F%2Fimages.example%2Fa%2520b.png%3Fx%3D1");
});

test("the local extension comes from the response type", () => {
  assert.equal(remoteImageExtension("image/jpeg; charset=binary"), "jpg");
  assert.equal(remoteImageExtension("image/avif"), "avif");
  assert.equal(remoteImageExtension("text/html"), null);
});
