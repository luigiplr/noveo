"use client";

// Marketing-page analytics only. posthog-js is loaded lazily, after the page has
// painted. Cookieless + memory persistence means no cookies, localStorage or a
// person profile; no autocapture, replay, surveys or automatic history capture.
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import type { PostHog } from "posthog-js";
import { isPostHogPath, NOVEO_POSTHOG_KEY } from "@/posthog";

let client: PostHog | null = null;
let loading: Promise<PostHog> | null = null;

function loadPostHog(): Promise<PostHog> {
  if (client) return Promise.resolve(client);
  loading ??= import("posthog-js").then(({ default: posthog }) => {
    client = posthog.init(NOVEO_POSTHOG_KEY, {
      api_host: "https://us.i.posthog.com",
      ui_host: "https://us.posthog.com",
      defaults: "2025-11-30",
      cookieless_mode: "always",
      persistence: "memory",
      person_profiles: "never",
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      disable_session_recording: true,
      disable_surveys: true,
    });
    return client;
  });
  return loading;
}

export function PostHogAnalytics() {
  const pathname = usePathname();

  useEffect(() => {
    if (!isPostHogPath(pathname)) return;
    let current = true;
    void loadPostHog().then((posthog) => {
      if (current) posthog.capture("$pageview", { $current_url: `${window.location.origin}${pathname}` });
    });
    const clicked = (event: MouseEvent) => {
      const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!anchor || !client) return;
      const href = anchor.getAttribute("href") ?? "";
      if (href === "/app") client.capture("start_building_click", { page: pathname });
      else if (anchor.hostname === "github.com" && anchor.pathname.startsWith("/luigiplr/noveo")) client.capture("github_click", { page: pathname });
    };
    document.addEventListener("click", clicked);
    return () => {
      current = false;
      document.removeEventListener("click", clicked);
    };
  }, [pathname]);

  return null;
}
