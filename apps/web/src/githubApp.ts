// GitHub through the visitor's own GitHub App, in place of a pasted token. Noveo has no server,
// and GitHub's OAuth sign-in (github.com/login/*) refuses browser requests, but the app flow
// runs on api.github.com, which allows CORS:
//
// 1. Create: the tab posts a manifest (name, permissions, our callback) to GitHub's "new app"
//    page in a popup. GitHub creates a private app in the visitor's account and comes back to
//    /oauth/callback with a code; POST /app-manifests/{code}/conversions turns it into the
//    app's id and private key, which stay in this browser (IndexedDB) like a token would.
// 2. Install: the visitor picks repositories on GitHub's install page, which comes back with
//    the installation's id.
// 3. Use: @octokit/auth-app signs the app's JWT with WebCrypto and trades it for an hour's
//    installation token, renewed as needed. Commits show the visitor as author.
//
// An installation can't create repositories in a personal account (that needs a user token),
// so new repositories are made on GitHub and added to the app there.
import type { Octokit } from "@octokit/rest";
import { popupFlow, redirectUri } from "@/ui/oauth/core";
import { toPkcs8 } from "@/pkcs8";

export type GithubApp = {
  id: number;
  slug: string;
  htmlUrl: string;
  /** PKCS#8, ready for WebCrypto. */
  privateKey: string;
  owner: { login: string; id: number; avatarUrl: string };
};

/**
 * What the app may do: write files (and workflow files) and open pull requests in the
 * repositories it is given. Apps made before pull_requests was added lack it; the push dialog
 * then keeps GitHub's compare link (src/githubPull.ts prBlocker).
 */
function manifest(name: string) {
  const back = redirectUri();
  return {
    name,
    url: "https://noveo.dev",
    description: "Import and push your Noveo projects, and open pull requests. Made from noveo.dev, owned by you.",
    redirect_url: back,
    setup_url: back,
    setup_on_update: true,
    callback_urls: [back],
    public: false,
    hook_attributes: { url: "https://noveo.dev/", active: false },
    default_permissions: { contents: "write", metadata: "read", workflows: "write", pull_requests: "write" },
    default_events: [],
  };
}

/** App names are unique across GitHub: a short random tail keeps one from clashing. */
const appName = () => `Noveo ${crypto.getRandomValues(new Uint32Array(1))[0]!.toString(36).slice(0, 5)}`;

let OctokitClass: Promise<typeof Octokit> | undefined;
const loadOctokit = () => (OctokitClass ??= import("@octokit/rest").then((m) => m.Octokit));

/** Step 1, inside a click: GitHub's page to create the app, then its id and key. */
export async function createApp(signal?: AbortSignal): Promise<GithubApp> {
  const back = await popupFlow(async (w, state) => {
    // The popup is still about:blank on our origin: a form there posts the manifest to GitHub.
    const d = w.document;
    d.title = "Creating your GitHub app…";
    const form = d.createElement("form");
    form.method = "post";
    form.action = `https://github.com/settings/apps/new?state=${encodeURIComponent(state)}`;
    const input = d.createElement("input");
    input.type = "hidden";
    input.name = "manifest";
    input.value = JSON.stringify(manifest(appName()));
    form.append(input);
    d.body.append(form);
    form.submit();
  }, { signal });
  const code = back.get("code");
  if (!code) throw new Error("GitHub didn't create the app.");
  const ok = new (await loadOctokit())();
  const { data } = await ok.rest.apps.createFromManifest({ code });
  const owner = data.owner as { login?: string; id: number; avatar_url?: string } | null;
  if (!data.pem || !owner) throw new Error("GitHub created the app but didn't send its key. Delete it on GitHub and try again.");
  return {
    id: data.id,
    slug: data.slug ?? String(data.id),
    htmlUrl: data.html_url,
    privateKey: toPkcs8(data.pem),
    owner: { login: owner.login ?? "", id: owner.id, avatarUrl: owner.avatar_url ?? "" },
  };
}

/** Step 2, inside a click: GitHub's page to pick repositories; the installation's id. */
export async function installApp(app: GithubApp, signal?: AbortSignal): Promise<number> {
  const back = await popupFlow(async (w, state) => {
    w.location.href = `https://github.com/apps/${encodeURIComponent(app.slug)}/installations/new?state=${encodeURIComponent(state)}`;
  }, { signal });
  if (back.get("setup_action") === "request") throw new Error("An organization owner has to approve the app first.");
  const id = Number(back.get("installation_id"));
  return Number.isFinite(id) && id > 0 ? id : findInstallation(app).then((x) => x ?? Promise.reject(new Error("The app isn't installed yet.")));
}

/** An installation of the app, if it has one (when the install page's return was missed). */
export async function findInstallation(app: GithubApp): Promise<number | null> {
  const ok = await appOctokit(app);
  const { data } = await ok.rest.apps.listInstallations({ per_page: 100 });
  return (data.find((i) => i.account?.id === app.owner.id) ?? data[0])?.id ?? null;
}

const authApp = () => import("@octokit/auth-app").then((m) => m.createAppAuth);

/** An Octokit that acts as the app itself (its JWT): for finding installations. */
async function appOctokit(app: GithubApp): Promise<Octokit> {
  const [C, createAppAuth] = await Promise.all([loadOctokit(), authApp()]);
  return new C({ authStrategy: createAppAuth, auth: { appId: app.id, privateKey: app.privateKey } });
}

/** An Octokit that acts as the installation: installation tokens, renewed by auth-app. */
export async function installationOctokit(app: GithubApp, installationId: number): Promise<Octokit> {
  const [C, createAppAuth] = await Promise.all([loadOctokit(), authApp()]);
  return new C({ authStrategy: createAppAuth, auth: { appId: app.id, privateKey: app.privateKey, installationId } });
}

/** GitHub's page for the installation's repositories, to add or remove some. */
export const installationSettingsUrl = (installationId: number) => `https://github.com/settings/installations/${installationId}`;
