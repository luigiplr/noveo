// Where optimize_images writes its results (src/media/imageWork.ts targetPath).
import { test } from "node:test";
import assert from "node:assert/strict";
import { targetPath } from "../src/media/imageWork.ts";

test("a new format goes beside the original", () => {
  assert.equal(targetPath("public/images/hero.png", "webp", false), "public/images/hero.webp");
  assert.equal(targetPath("public/a.b/hero.JPG", "avif", false), "public/a.b/hero.avif");
});

test("the same format gets .min unless it replaces", () => {
  assert.equal(targetPath("public/hero.png", "png", false), "public/hero.min.png");
  assert.equal(targetPath("public/hero.jpeg", "jpeg", false), "public/hero.min.jpeg");
  assert.equal(targetPath("public/hero.jpeg", "jpeg", true), "public/hero.jpeg");
});

test("replace with a new format changes the extension", () => {
  assert.equal(targetPath("public/hero.png", "jpeg", true), "public/hero.jpg");
});
