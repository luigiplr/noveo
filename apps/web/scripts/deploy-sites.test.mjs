// A project's sites: reading old prefs as sites, the button's default, history and promote
// (src/deploy/sites.ts).
//   node --test scripts/deploy-sites.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { HISTORY_MAX, newSite, newerElsewhere, nextEnv, primaryOf, promoteSource, sitesOf, updatesAllowed, withRecord, withSites } from "../src/deploy/sites.ts";

const rec = (provider, at, extra = {}) => ({ provider, url: `https://${provider}-app.example`, at, ...extra });
const seq = (...values) => { let i = 0; return () => values[i++ % values.length]; };

test("old prefs read as one Production site per host, keeping Keep in sync and Railway's ids", () => {
  const railway = { projectId: "p", environmentId: "e", serviceId: "s" };
  const sites = sitesOf({ target: "vercel", names: { vercel: "shop", railway: "shop-api" }, last: { vercel: rec("vercel", 5), railway: rec("railway", 3) }, ids: { railway }, link: { provider: "railway", since: 1 } });
  assert.deepEqual(sites.map((s) => [s.id, s.name, s.env, s.updates]), [["vercel", "shop", "production", "click"], ["railway", "shop-api", "production", "change"]]);
  assert.deepEqual(sites[1].ids, { railway });
  assert.equal(sites[0].history.length, 1);
});

test("Keep in sync to a host that never deployed still becomes a site", () => {
  const sites = sitesOf({ target: null, names: { vercel: "shop" }, last: {}, ids: {}, link: { provider: "vercel", since: 9 } });
  assert.deepEqual(sites.map((s) => [s.id, s.updates, s.history.length]), [["vercel", "change", 0]]);
});

test("saved sites win over the old fields", () => {
  const s = newSite({ provider: "noveo", name: "x", env: "preview", sites: [], now: 1, random: () => 0.5 });
  assert.deepEqual(sitesOf({ target: "vercel", names: {}, last: { vercel: rec("vercel", 1) }, ids: {}, sites: [s] }), [s]);
});

test("the button's default is never production when there's another site", () => {
  const prod = { ...newSite({ provider: "vercel", name: "a", env: "production", sites: [], random: () => 0.1 }) };
  const prev = { ...newSite({ provider: "noveo", name: "b", env: "preview", sites: [prod], random: () => 0.2 }) };
  assert.equal(primaryOf([prod]), prod);
  assert.equal(primaryOf([prod, prev]), prev);
  assert.equal(primaryOf([prod, prev], prod.id), prod);
  assert.equal(primaryOf([prod, prev], "gone"), prev);
  assert.equal(primaryOf([]), undefined);
});

test("new sites go Production, then Preview, then Development", () => {
  const a = newSite({ provider: "vercel", name: "a", env: nextEnv([]), sites: [] });
  assert.equal(a.env, "production");
  assert.equal(a.updates, "click");
  const b = newSite({ provider: "vercel", name: "b", env: nextEnv([a]), sites: [a] });
  assert.equal(b.env, "preview");
  assert.equal(nextEnv([a, b]), "development");
  assert.equal(newSite({ provider: "vercel", name: "c", env: "development", sites: [] }).updates, "change");
});

test("ids are unique in the list", () => {
  const random = seq(0.5, 0.5, 0.25);
  const a = newSite({ provider: "vercel", name: "a", env: "production", sites: [], random });
  const b = newSite({ provider: "vercel", name: "b", env: "preview", sites: [a], random });
  assert.notEqual(a.id, b.id);
  assert.match(a.id, /^vercel-[0-9a-z]{5}$/);
});

test("production never syncs on every change", () => {
  assert.equal(updatesAllowed("production", "change"), false);
  assert.equal(updatesAllowed("production", "turn"), true);
  assert.equal(updatesAllowed("preview", "change"), true);
});

test("history keeps the newest ten", () => {
  let s = newSite({ provider: "vercel", name: "a", env: "production", sites: [] });
  for (let i = 0; i < HISTORY_MAX + 3; i++) s = withRecord(s, rec("vercel", i, { id: `d${i}` }));
  assert.equal(s.history.length, HISTORY_MAX);
  assert.equal(s.history[0].id, `d${HISTORY_MAX + 2}`);
});

test("promote takes the newest deploy on another site of the same host", () => {
  const prod = withRecord(newSite({ provider: "vercel", name: "a", env: "production", sites: [], random: () => 0.1 }), rec("vercel", 1));
  const prev = withRecord(newSite({ provider: "vercel", name: "a", env: "preview", sites: [], random: () => 0.2 }), rec("vercel", 5, { id: "dp" }));
  const other = withRecord(newSite({ provider: "noveo", name: "b", env: "preview", sites: [], random: () => 0.3 }), rec("noveo", 9));
  const src = promoteSource([prod, prev, other], prod);
  assert.equal(src.site.id, prev.id);
  assert.equal(src.rec.id, "dp");
  assert.equal(newerElsewhere([prod, prev], prod)?.id, prev.id);
  assert.equal(promoteSource([prod, other], prod), null);
});

test("withSites drops a primary that isn't a site any more", () => {
  const a = newSite({ provider: "vercel", name: "a", env: "production", sites: [] });
  assert.equal(withSites({ target: null, names: {}, last: {}, ids: {}, primary: "gone" }, [a]).primary, null);
  assert.equal(withSites({ target: null, names: {}, last: {}, ids: {}, primary: a.id }, [a]).primary, a.id);
});
