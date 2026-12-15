// The typed registries built-ins and extensions register into (src/registry.ts).
//   node --test scripts/registry.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { Registry } from "../src/registry.ts";
import { publishPlan, sitesOf } from "../src/deploy/sites.ts";

const ext = (pkg) => ({ kind: "extension", pkg });

test("built-ins first, in order, and an id is taken once", () => {
  const r = new Registry("deploy target");
  r.register({ id: "vercel", label: "Vercel" });
  r.register({ id: "zip", label: "Download" });
  r.register({ id: "fly", label: "Fly" }, ext("noveo-fly"));
  assert.deepEqual(r.ids(), ["vercel", "zip", "fly"]);
  assert.equal(r.get("vercel").origin.kind, "builtin");
  assert.equal(r.get("fly").origin.pkg, "noveo-fly");
  assert.throws(() => r.register({ id: "vercel", label: "Mine" }, ext("evil")), /already a deploy target called vercel/);
  assert.equal(r.get("vercel").label, "Vercel");
});

test("an extension's entries go when it does, and listeners hear each change", () => {
  const r = new Registry("backend");
  let heard = 0;
  const off = r.subscribe(() => heard++);
  r.register({ id: "supabase" });
  const drop = r.register({ id: "turso" }, ext("noveo-turso"));
  r.register({ id: "d1" }, ext("noveo-turso"));
  assert.equal(heard, 3);
  drop();
  drop(); // twice is harmless
  assert.deepEqual(r.ids(), ["supabase", "d1"]);
  r.unregisterFrom("noveo-turso");
  assert.deepEqual(r.ids(), ["supabase"]);
  assert.equal(r.version(), 5);
  off();
  r.register({ id: "neon" });
  assert.equal(heard, 5);
});

test("entries are frozen copies", () => {
  const r = new Registry("project kind");
  const item = { id: "next", label: "Next.js" };
  r.register(item);
  item.label = "changed";
  assert.equal(r.get("next").label, "Next.js");
  assert.throws(() => { "use strict"; r.get("next").label = "x"; });
});

test("Publish updates an extension's host when the app passes the registry's hosts", () => {
  const rec = { provider: "fly", url: "https://my-app.fly.dev", at: 1 };
  const prefs = { target: "fly", names: { fly: "my-app" }, last: { fly: rec }, ids: {} };
  assert.equal(publishPlan(sitesOf(prefs), null, () => true, undefined, ["noveo", "vercel"]).kind, "pick");
  assert.equal(publishPlan(sitesOf(prefs), null, () => true, undefined, ["vercel", "fly"]).kind, "update");
});
