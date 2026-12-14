// Sign in with EUrouter (https://www.eurouter.ai/docs/concepts/oauth): OpenRouter's app
// flow, for an EU-hosted router. No registration. Its docs don't mention `state`, so it
// rides in the callback address.
import { keyApp } from "./keyApp";

export const { provider: eurouter, authorizeUrl, exchange } = keyApp({
  id: "oauth-eurouter",
  label: "EUrouter",
  // No mark in simple-icons: a neutral "EU" monogram.
  logo: { path: "M3 5h7v2H5v4h4v2H5v4h5v2H3zm9 0h2v10a3 3 0 0 0 6 0V5h2v10a5 5 0 0 1-10 0z", title: "EUrouter" },
  note: "Uses your EUrouter credits.",
  authorize: "https://api.eurouter.ai/api/v1/auth",
  api: "https://api.eurouter.ai/api/v1",
  defaultModel: "qwen3.6-27b",
  echoesState: false,
});
