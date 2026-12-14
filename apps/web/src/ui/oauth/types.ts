// The sign-in registry's shape: one entry per model provider a visitor can sign in to.
// Settings renders these generically (label, logo, a button, who is signed in); the
// agent (src/ui/factory.ts routeOf) takes the base URL, a fresh token and the headers.

/** A monochrome 24x24 logo (simple-icons, CC0; the marks are their owners' trademarks). */
export type OAuthLogo = { path: string; title: string };

export type OAuthStatus = {
  signedIn: boolean;
  /** Who: an email, a user name, or a key's label. */
  account?: string;
  /** A second line, such as a plan or credit left. */
  detail?: string;
};

/** A device code sign-in in progress: show the code and a link to the page that takes it. */
export type DeviceCode = { userCode: string; verificationUrl: string; expiresAt: number };
/** A provider's copy-code page and the input it needs back. */
export type PasteRequest = { url: string; message: string; placeholder?: string };
/**
 * An experimental provider's warning. Settings shows it before every sign-in. `notice`: a calmer
 * one for a sign-in that works like the provider's own CLI (no warning sign, no checkbox; the
 * acknowledgement is the line above Continue).
 */
export type OAuthWarning = {
  title: string; points: string[]; acknowledge: string; confirm: string; notice?: boolean;
  /** Its picture (SignInNotice's band): you, Noveo acting for you as `cli`, and the provider. Without one, the warning sign. */
  picture?: { provider: string; providerMark: string; providerEvenOdd?: boolean; cli: string; cliMark?: string };
};

type StartOptions = {
  signal?: AbortSignal;
  /** Device flows call this with the code to show; popup flows never do. */
  onDeviceCode?: (code: DeviceCode) => void;
  /** Copy-code flows ask their UI for the code shown after the visitor opens url. */
  onPaste?: (request: PasteRequest) => Promise<string>;
};

export interface OAuthProvider {
  /** Also the Settings preset id and the libfx custom provider name. */
  readonly id: `oauth-${string}`;
  readonly label: string;
  readonly logo: OAuthLogo;
  /** "popup": start() opens a window. "device": a code to enter elsewhere. "paste": open a page, then paste its code. */
  readonly flow: "popup" | "device" | "paste";
  /** A "paste" flow's page shows a code (the default), or lands on an address that doesn't load, to copy from the address bar. */
  readonly pastes?: "code" | "address";
  /** Experimental flows require an explicit acknowledgement before start(). */
  readonly warning?: OAuthWarning;
  /** False when this build lacks what it needs (a client id): hide the entry. */
  available(): boolean;
  /** One short line under the button, or "". */
  readonly note: string;

  /** From memory: call load() once first. */
  status(): OAuthStatus;
  load(): Promise<OAuthStatus>;
  onChange(listener: () => void): () => void;
  /** Signs in and keeps the token. Rejects with a short message, or an AbortError when cancelled. */
  start(options?: StartOptions): Promise<OAuthStatus>;
  signOut(): Promise<void>;

  /** Model calls: an OpenAI Chat Completions prefix ({baseUrl}/chat/completions). */
  readonly baseUrl: string;
  readonly defaultModel: string;
  /** A current access token, refreshed first when it is about to expire. Throws when signed out. */
  token(): Promise<string>;
  /** Extra headers every model request needs (beyond authorization). */
  headers(): Record<string, string>;
  /** Model discovery over the caller's selected transport (defaults to the provider's usual one). */
  models(net?: typeof fetch): Promise<string[]>;
}
