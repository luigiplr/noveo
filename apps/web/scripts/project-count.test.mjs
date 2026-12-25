import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { countable, isFirstMessage, isFreshProject, onlyTheCount } from "../src/projectCount.ts";

const fresh = { projectTouched: false, versions: [{}], chat: [] };

test("a project counts once: its first message, before anyone has used it", () => {
  assert.equal(isFreshProject(fresh), true);
  assert.equal(isFreshProject({ ...fresh, chat: [{ kind: "meta" }] }), true);
  assert.equal(isFreshProject({ ...fresh, chat: [{ kind: "user" }] }), false);
  assert.equal(isFreshProject({ ...fresh, projectTouched: true }), false, "a cleared chat, or an import, isn't a new project");
  assert.equal(isFreshProject({ ...fresh, versions: [{}, {}] }), false);
});

test("a WordPress project's first message counts, though its site isn't in the files the check compares", () => {
  const wp = { ...fresh, projectTouched: true, projectId: "a", projects: [{ id: "a", kind: "wordpress" }, { id: "b", kind: "next" }] };
  assert.equal(isFirstMessage(wp), true);
  assert.equal(isFreshProject(wp), false, "the welcome deletes a fresh starter: a used site must never look like one");
  assert.equal(isFirstMessage({ ...wp, chat: [{ kind: "user" }] }), false);
  assert.equal(isFirstMessage({ ...wp, versions: [{}, {}] }), false);
  assert.equal(isFirstMessage({ ...wp, projectId: "b" }), false);
  assert.equal(isFirstMessage({ ...wp, projectId: "b", projectTouched: false }), true);
});

test("declining, Do Not Track and anywhere but noveo.dev send nothing", () => {
  assert.equal(countable("noveo.dev", null, false), true);
  assert.equal(countable("noveo.dev", "accepted", false), true);
  assert.equal(countable("noveo.dev", "declined", false), false);
  assert.equal(countable("noveo.dev", null, true), false);
  for (const host of ["localhost", "noveo.localhost", "evilnoveo.dev", "noveo.dev.example.com"]) assert.equal(countable(host, null, false), false, host);
});

test("only the count leaves, without the page, the project or an id", () => {
  assert.equal(onlyTheCount(null), null);
  assert.equal(onlyTheCount({ event: "$pageview", properties: {} }), null);
  const sent = onlyTheCount({
    event: "project_started", uuid: "u", $set: { a: 1 }, $set_once: { b: 1 },
    properties: { token: "phc_x", distinct_id: "$posthog_cookieless", $cookieless_mode: true, $browser: "Chrome", $current_url: "https://noveo.dev/app/abc", $pathname: "/app/abc", title: "Tax helper", $title: "Tax helper", $referrer: "https://a.example", $session_id: "s", $device_id: "d", $screen_width: 1440 },
  });
  assert.deepEqual(sent, { event: "project_started", uuid: "u", properties: { token: "phc_x", distinct_id: "$posthog_cookieless", $cookieless_mode: true, $browser: "Chrome" } });
});

test("/privacy tells people about it", () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.match(read("../src/landing/privacyPolicy.tsx"), /first message in a new project/);
  assert.match(read("../src/landing/PrivacyPage.tsx"), /src\/projectCount\.ts/);
});
