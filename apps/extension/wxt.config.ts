import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "wxt";

// One source, every browser: `pnpm build` (Chrome, Edge, Brave, Arc: MV3), `pnpm build:firefox`
// (MV2 here, as WXT does by default), `pnpm build:safari` (convert with Xcode's
// safari-web-extension-converter). https://wxt.dev
export default defineConfig({
  vite: () => ({ plugins: [react(), tailwindcss()] }),
  manifest: ({ browser }) => ({
    name: "Noveo Network",
    description: "Lets Noveo reach sites that block requests from a browser tab: model providers and pages its agent opens. Only Noveo's own pages can use it.",
    // Any site: the agent's model provider and the pages it fetches are the person's choice.
    host_permissions: ["<all_urls>"],
    // Stable Chrome ID for the native Relay host manifest (dev.noveo.relay).
    ...(browser === "chrome" ? { key: "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAzRTvs6DjS/4VbamTTTYbq6Za2XBUQRbvApPL7cHHNOVU5/KLXirOZUFA61ZIl4yvLl9okW4Jmz8scxZhQcjZ8F1ygq5NDjQ2rHXlAc1HLiQP4STREi2avF6DUHuhVHwtqWVFkNcosad67eIZsA7RG1iSCQ97S9+bCa0xRckgEWBU08ldsFR30z5l3nmDNs2VAiVQmw8vDmoHojZM+4hG/zOQf/x7KWklt8nGWt8UhApBmWFgmPPQFm8M781H00T1w8CToe9+qeYGUMNndF7n2QkOO56REBr2pbfPMRF7KnE33s2kg8L7Md/00b3Z0LNdSy5KPr/jqOSbc1bR+38sDQIDAQAB" } : {}),
    // nativeMessaging: the Relay app's dev.noveo.relay host (desktop/src-tauri/src/relay.rs allows this key's ID).
    permissions: browser === "chrome" ? ["storage", "nativeMessaging"] : ["storage"],
    action: { default_title: "Noveo Network" },
    // The Firefox id stays the one it shipped with, so an installed copy keeps updating.
    ...(browser === "firefox"
      ? { browser_specific_settings: { gecko: { id: "network@v0id.build", strict_min_version: "115.0" } } }
      : {}),
    icons: { 16: "icon/16.png", 48: "icon/48.png", 128: "icon/128.png" },
  }),
});
