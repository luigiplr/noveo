// Deploy credentials and per-project deploy choices, in this browser's IndexedDB only.
// A database of its own ("v0id-deploy"), so "Forget" is one delete and nothing here is
// ever written to the guest's disk, to localStorage, or to a log.
import type { DeployRecord, ProjectDeployPrefs } from "./types";

const DB = "v0id-deploy";
const SECRETS = "credentials";
const PREFS = "projects";

let db: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
  return (db ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(SECRETS);
      req.result.createObjectStore(PREFS);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  }));
}

async function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await open();
  return new Promise((resolve, reject) => {
    const r = fn(d.transaction(store, mode).objectStore(store));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error("IndexedDB request failed"));
  });
}

/** What each provider keeps: the token and the account it acts on. */
export type Choice = { id: string | null; name: string };
/** A sign-in's access token (in `token`) renews with these (./signIn.ts); a pasted token has neither. */
export type Renewal = { refreshToken?: string; expiresAt?: number };
export type Credentials = {
  /** A pasted token has no refreshToken or expiresAt; a sign-in (./vercelSignIn, ./signIn) has both. */
  vercel: { token: string; teamId?: string; teamName?: string; user?: string; choices?: Choice[] } & Renewal;
  cloudflare: { token: string; accountId: string; accountName?: string; user?: string; choices?: Choice[] } & Renewal;
  /** `cli`: signed in through the Railway CLI's client (./signIn), which renews it. */
  railway: { token: string; workspaceId?: string; workspaceName?: string; user?: string; choices?: Choice[]; cli?: boolean } & Renewal;
};
export type CredentialProvider = keyof Credentials;

const listeners = new Set<() => void>();
const changed = () => { for (const l of listeners) l(); };
export const onCredentialsChange = (l: () => void) => (listeners.add(l), () => listeners.delete(l));

export const credentials = {
  get: <P extends CredentialProvider>(p: P) => run<Credentials[P] | undefined>(SECRETS, "readonly", (s) => s.get(p)),
  async set<P extends CredentialProvider>(p: P, value: Credentials[P]) {
    await run(SECRETS, "readwrite", (s) => s.put(value, p));
    changed();
  },
  /** "Forget": the token and account are gone from this browser. */
  async forget(p: CredentialProvider) {
    await run(SECRETS, "readwrite", (s) => s.delete(p));
    changed();
  },
};

/** A project's own secrets for its deploys: the live site's database URL (packages/guest/skills/database). */
export type ProjectSecrets = { databaseUrl?: string };
const secretKey = (projectId: string) => `project:${projectId}`;
export const projectSecrets = {
  get: (projectId: string) => run<ProjectSecrets | undefined>(SECRETS, "readonly", (s) => s.get(secretKey(projectId))).then((v) => v ?? {}),
  async set(projectId: string, value: ProjectSecrets) {
    if (value.databaseUrl) await run(SECRETS, "readwrite", (s) => s.put(value, secretKey(projectId)));
    else await run(SECRETS, "readwrite", (s) => s.delete(secretKey(projectId)));
    changed();
  },
};

/**
 * What a deploy is made from: the files' fingerprint, and a short SHA-256 of the variables it
 * sets (so a new database URL redeploys; the URL itself is never kept outside the secrets).
 */
export async function deployKey(fingerprint: string | undefined, env: Record<string, string>): Promise<string | undefined> {
  if (!fingerprint) return undefined;
  const keys = Object.keys(env).sort();
  if (!keys.length) return fingerprint;
  const bytes = new TextEncoder().encode(keys.map((k) => `${k}=${env[k]}`).join("\n"));
  const sum = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return `${fingerprint}+${Array.from(sum.subarray(0, 6), (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

const emptyPrefs = (): ProjectDeployPrefs => ({ target: null, names: {}, last: {}, ids: {} });

export const projectPrefs = {
  async get(projectId: string): Promise<ProjectDeployPrefs> {
    const v = await run<ProjectDeployPrefs | undefined>(PREFS, "readonly", (s) => s.get(projectId)).catch(() => undefined);
    return { ...emptyPrefs(), ...v };
  },
  async patch(projectId: string, fn: (p: ProjectDeployPrefs) => ProjectDeployPrefs) {
    const next = fn(await projectPrefs.get(projectId));
    await run(PREFS, "readwrite", (s) => s.put(next, projectId));
    return next;
  },
  async record(projectId: string, rec: DeployRecord) {
    return projectPrefs.patch(projectId, (p) => ({ ...p, target: rec.provider, last: { ...p.last, [rec.provider]: rec } }));
  },
  del: (projectId: string) => Promise.all([run(PREFS, "readwrite", (s) => s.delete(projectId)), projectSecrets.set(projectId, {})]).then(() => {}),
};
