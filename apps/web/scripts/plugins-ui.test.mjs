// The rules behind the package UI: turning one part on or off, telling an update from the
// installed pin, the lines a grant reads as, template slugs and secret names.
//   node --test scripts/plugins-ui.test.mjs
import "./ts-resolve.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";

const { selectParts, togglePart } = await import("../src/plugins/parts.ts");
const { newerListing } = await import("../src/plugins/updates.ts");
const { grantLines, templateSlug, shortIntegrity } = await import("../src/plugins/describe.ts");
const { envName } = await import("../src/plugins/secretRequests.ts");

const parts = { extensions: ["extensions/a.js"], skills: ["skills/design", "skills/db"], templates: [], prompts: ["prompts/[x].md"], themes: [] };

test("one part off, then on again, leaves no filter", () => {
  const off = togglePart(parts, undefined, "skills", "skills/db", false);
  assert.deepEqual(selectParts(parts, off).skills, ["skills/design"]);
  assert.equal(togglePart(parts, off, "skills", "skills/db", true), undefined);
});

test("the last part off is an empty list, and other kinds are kept", () => {
  const a = togglePart(parts, { skills: ["skills/design"] }, "extensions", "extensions/a.js", false);
  assert.deepEqual(a, { skills: ["skills/design"], extensions: [] });
  assert.deepEqual(selectParts(parts, a).extensions, []);
});

test("a path with glob characters matches only itself", () => {
  const f = togglePart({ ...parts, prompts: ["prompts/[x].md", "prompts/x.md"] }, undefined, "prompts", "prompts/x.md", false);
  assert.deepEqual(selectParts({ ...parts, prompts: ["prompts/[x].md", "prompts/x.md"] }, f).prompts, ["prompts/[x].md"]);
});

const installed = (over = {}) => ({ id: "npm:noveo-fly", source: "npm:noveo-fly@1.2.0", version: "1.2.0", ...over });
const listing = (over = {}) => ({ id: "npm:noveo-fly", source: "npm:noveo-fly@1.3.0", version: "1.3.0", compatible: true, ...over });

test("an update is a newer compatible version, not the same or an older one", () => {
  assert.equal(newerListing(installed(), [listing()])?.version, "1.3.0");
  assert.equal(newerListing(installed(), [listing({ version: "1.1.0", source: "npm:noveo-fly@1.1.0" })]), null);
  assert.equal(newerListing(installed(), [listing({ compatible: false })]), null);
  assert.equal(newerListing(installed({ pending: { source: "npm:noveo-fly@1.3.0" } }), [listing()]), null);
  assert.equal(newerListing(installed(), null), null);
});

test("a git package's update is any other commit", () => {
  const e = { id: "git:github.com/o/r", source: `git:github.com/o/r@${"a".repeat(40)}`, version: "0.1.0" };
  assert.ok(newerListing(e, [{ id: e.id, source: `git:github.com/o/r@${"b".repeat(40)}`, version: "0.1.0", compatible: true }]));
});

test("a grant reads as one line per permission and host", () => {
  assert.deepEqual(grantLines({ permissions: ["files:read", "net"], net: ["api.a.com", "b.com"] }).map((l) => l.label),
    ["Read your project's files", "Reach api.a.com", "Reach b.com"]);
  assert.deepEqual(grantLines({ permissions: [], net: ["files.stripe.com"] }).map((l) => l.key), ["net:files.stripe.com"]);
});

test("template slugs match the indexer's", () => {
  assert.equal(templateSlug("@acme/Noveo-Kit", "templates/SaaS starter"), "noveo-kit-saas-starter");
});

test("secret names are environment variable names", () => {
  assert.equal(envName("api_key"), "API_KEY");
  assert.equal(envName("stripeTestKey"), "STRIPE_TEST_KEY");
  assert.equal(envName("2fa"), "KEY_2FA");
});

test("integrity is shortened, a commit to 12 characters", () => {
  assert.equal(shortIntegrity("a".repeat(40)), "aaaaaaaaaaaa");
  assert.equal(shortIntegrity("sha512-9xQabcdefghijklmnf2A="), "sha512-9xQa…f2A=");
});
