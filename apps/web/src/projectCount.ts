// The one thing the app counts without asking first: that a new project got its first message, so
// we know whether anyone who opens Noveo starts something. (Opening the app makes a project by
// itself, so projects made would count visits.) It says that it happened and in what browser,
// system and time zone; never the project, the message, the page or an id. Nothing is kept in the
// browser, and it isn't sent once someone declines (usage.ts), under Do Not Track, or from
// anywhere but noveo.dev. /privacy says all of this: change them together.
import type { CaptureResult, PostHog } from "posthog-js";
import { NOVEO_POSTHOG_KEY } from "./posthog.ts";
import { recordEvent, usageChoice, type UsageChoice } from "./usage.ts";

const EVENT = "project_started";

/** What PostHog needs to take the event and tell one day's visitors apart without an id, and the browser, system and time zone. */
const KEPT = new Set(["token", "distinct_id", "$cookieless_mode", "$process_person_profile", "$insert_id", "$time", "$lib", "$lib_version", "$host", "$raw_user_agent", "$browser", "$browser_version", "$os", "$device_type", "$timezone"]);

type Used = { projectTouched: boolean; versions: readonly unknown[]; chat: ReadonlyArray<{ kind: string }> };

/** Nobody has used the open project yet: nothing written, no versions, nothing asked. */
export function isFreshProject(s: Used): boolean {
  return !s.projectTouched && s.versions.length <= 1 && !s.chat.some((c) => c.kind === "user");
}

/**
 * The message about to be sent is a new project's first. A WordPress site isn't in the files
 * projectTouched compares, so there only its versions and chat say whether it's been used.
 */
export function isFirstMessage(s: Used & { projectId: string | null; projects: ReadonlyArray<{ id: string; kind?: string }> }): boolean {
  const wordpress = s.projects.find((p) => p.id === s.projectId)?.kind === "wordpress";
  return isFreshProject(wordpress ? { ...s, projectTouched: false } : s);
}

export function countable(host: string, choice: UsageChoice | null, doNotTrack: boolean): boolean {
  return (host === "noveo.dev" || host === "gh.noveo.dev") && choice !== "declined" && !doNotTrack;
}

/** The last word on what leaves: this event with the properties in KEPT, and no other event. */
export function onlyTheCount(e: CaptureResult | null): CaptureResult | null {
  if (e?.event !== EVENT) return null;
  const { $set: _set, $set_once: _once, ...rest } = e;
  return { ...rest, properties: Object.fromEntries(Object.entries(e.properties).filter(([k]) => KEPT.has(k))) };
}

let counter: Promise<PostHog> | null = null;

function startCounter(): Promise<PostHog> {
  counter ??= import("posthog-js").then(({ default: posthog }) =>
    posthog.init(NOVEO_POSTHOG_KEY, {
      api_host: "https://us.i.posthog.com",
      defaults: "2025-11-30",
      cookieless_mode: "always",
      persistence: "memory",
      person_profiles: "never",
      respect_dnt: true,
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      capture_exceptions: false,
      capture_performance: false,
      disable_session_recording: true,
      disable_surveys: true,
      disable_product_tours: true,
      // No settings fetched and no extensions loaded: this one only counts.
      advanced_disable_flags: true,
      disable_external_dependency_loading: true,
      before_send: onlyTheCount,
    }, "noveo-count"),
  );
  return counter;
}

const canCount = () => countable(location.hostname, usageChoice(), navigator.doNotTrack === "1");

/** Counts a project's first message. Never throws or delays the turn that calls it. */
export function countProjectStarted(): void {
  if (!canCount()) return;
  // Someone who accepted is already counted by their recording's client, which gets this too.
  if (usageChoice() === "accepted") { recordEvent(EVENT); return; }
  // Asked again once it has loaded: they may have declined meanwhile.
  void startCounter().then((ph) => { if (canCount()) ph.capture(EVENT); }, () => { /* offline or blocked: uncounted */ });
}
