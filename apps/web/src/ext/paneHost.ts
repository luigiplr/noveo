// An extension's pane: an MCP App (ext-apps) ui:// resource, shown as a tab in the right-hand
// pane. The package's extension starts in its own sandbox (./host.ts) for the pane, which reads
// the resource from it; the view then runs in a second frame through the same sandbox proxy
// (public/ext-sandbox.html, another origin, an opaque inner frame), talking to Noveo through
// ext-apps' AppBridge. The bridge forwards the view's tool calls and resource reads to that
// extension's server only, and passes Noveo's colours, fonts and radii as the host's style
// variables, so the pane matches light and dark.
import { AppBridge, PostMessageTransport, type McpUiHostContext, type McpUiStyles } from "@modelcontextprotocol/ext-apps/app-bridge";
import { sandboxUrl, startExtension, type RunningExtension } from "./host";

/** Noveo's tokens under the names ext-apps defines, read from the page's computed style. */
function hostStyles(): McpUiStyles {
  // McpUiStyles lists every key; a host may send any subset (the spec says so), hence the cast.
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return {
    "--color-background-primary": v("--background"),
    "--color-background-secondary": v("--surface"),
    "--color-background-tertiary": v("--muted"),
    "--color-background-inverse": v("--foreground"),
    "--color-background-ghost": "transparent",
    "--color-background-info": v("--agent-soft"),
    "--color-background-danger": v("--destructive"),
    "--color-background-success": v("--ok"),
    "--color-background-warning": v("--warn"),
    "--color-text-primary": v("--foreground"),
    "--color-text-secondary": v("--muted-foreground"),
    "--color-text-tertiary": v("--muted-foreground"),
    "--color-text-inverse": v("--background"),
    "--color-text-info": v("--agent"),
    "--color-text-danger": v("--destructive"),
    "--color-text-success": v("--ok-text"),
    "--color-text-warning": v("--warn-text"),
    "--color-border-primary": v("--border"),
    "--color-border-secondary": v("--input"),
    "--color-ring-primary": v("--ring"),
    "--font-sans": v("--font-sans"),
    "--font-mono": v("--font-mono"),
    "--font-weight-normal": "400",
    "--font-weight-medium": "500",
    "--font-text-xs-size": "0.6875rem",
    "--font-text-sm-size": "0.8125rem",
    "--font-text-md-size": "0.875rem",
    "--font-heading-sm-size": "0.9375rem",
    "--font-heading-md-size": "1.0625rem",
    "--border-radius-sm": "5px",
    "--border-radius-md": "7px",
    "--border-radius-lg": "8px",
    "--border-radius-xl": "12px",
  } as McpUiStyles;
}

export function hostContext(dark: boolean, el: HTMLElement): McpUiHostContext {
  return {
    theme: dark ? "dark" : "light",
    styles: { variables: hostStyles() },
    displayMode: "inline",
    availableDisplayModes: ["inline"],
    containerDimensions: { width: el.clientWidth, height: el.clientHeight },
    locale: navigator.language,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    platform: "web",
  };
}

export type MountedPane = { setContext(ctx: McpUiHostContext): void; close(): Promise<void> };

/** Starts the package's extension that serves `resource` and shows it in `el`. */
export async function mountPane(pkgId: string, resource: string, el: HTMLElement, ctx: () => McpUiHostContext): Promise<MountedPane> {
  const { extensionStore } = await import("./store");
  const store = await extensionStore();
  const e = await store.get(pkgId);
  if (!e?.enabled) throw new Error("This package is turned off.");

  // The bundle that serves the resource: the first whose server can read it.
  let run: RunningExtension | null = null;
  let html = "";
  for (const [entry, bundle] of Object.entries(await store.bundles(e.id))) {
    const r = await startExtension(e, entry, bundle, await store.assets(e.id, entry));
    const res = await r.client.readResource({ uri: resource }).catch(() => null);
    const text = res?.contents.find((c) => "text" in c && typeof c.text === "string") as { text: string } | undefined;
    if (text) { run = r; html = text.text; break; }
    await r.close();
  }
  if (!run) throw new Error(`${resource} isn't served by this package.`);

  const url = new URL(sandboxUrl());
  const frame = document.createElement("iframe");
  frame.title = `${e.name} pane`;
  frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms");
  frame.className = "absolute inset-0 size-full border-0 bg-transparent";
  frame.src = url.href;
  el.append(frame);

  const bridge = new AppBridge(run.client, { name: "noveo", version: "1.0.0" }, {
    openLinks: {},
    serverTools: {},
    serverResources: {},
    logging: {},
  }, { hostContext: ctx() });
  bridge.addEventListener("sandboxready", () => {
    // The view may reach the hosts the package was granted, and no others.
    const connectDomains = e.grant.permissions.includes("net") ? e.grant.net.map((h) => `https://${h}`) : [];
    void bridge.sendSandboxResourceReady({ html, csp: { connectDomains } });
  });
  bridge.onopenlink = async ({ url: link }) => {
    // Only web links, in a new tab that can't reach back.
    if (/^https?:\/\//.test(link)) window.open(link, "_blank", "noopener,noreferrer");
    return {};
  };
  await bridge.connect(new PostMessageTransport(frame.contentWindow!, frame.contentWindow!));

  const running = run;
  return {
    setContext: (c) => bridge.setHostContext(c),
    async close() {
      await bridge.teardownResource({}).catch(() => {});
      await bridge.close().catch(() => {});
      frame.remove();
      await running.close();
    },
  };
}
