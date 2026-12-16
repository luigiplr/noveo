// The harnesses the chat can run: fx (built in, the default) and four coding CLIs in the
// project's Linux. Each starts from its publisher's own npm package (the registry answers the
// tab; GitHub's release downloads don't): the linux-arm64 musl builds of Codex and OpenCode,
// Claude Code's embedded JavaScript on the disk's Bun, and pi's bundle on its Node. Each is
// pinned by version and SHA-512 (npm's `dist.integrity`, as hex). Claude Code is proprietary:
// its checked native package is unpacked without its Bun or bytecode, and each person signs in
// with their own key (https://code.claude.com/docs/en/legal-and-compliance). Codex is
// Apache-2.0; OpenCode and pi are MIT.
import type { PresetId } from "@/ui/settings";

export type HarnessId = "fx" | "claude" | "codex" | "opencode" | "pi";
export type CliId = Exclude<HarnessId, "fx">;

type CliExtension = {
  name: string;
  tarball: string;
  sha512: string;
  /** Where it lives inside this CLI's install directory, and where Pi discovers it (if an extension). */
  path: string;
  target?: string;
};

export type Cli = {
  id: CliId;
  name: string;
  /** The one provider it works with; null: any provider with a key saved here. */
  provider: "anthropic" | "openai" | null;
  /** Each provider's key, and the variable it goes in at launch (never onto the disk). */
  keys: Partial<Record<PresetId, string>>;
  version: string;
  tarball: string;
  sha512: string;
  /** Download and installed sizes, in bytes. */
  download: number;
  installed: number;
  /** What is taken from the tarball (paths inside it), and the file that runs. */
  files: string[];
  /** Extra pinned npm packages unpacked beside the CLI and synced into its extension directory. */
  extensions?: CliExtension[];
  bin: string;
  /** Noveo serves a smaller packed copy; the npm tarball is the fallback (pnpm dev). */
  pack?: boolean;
  /** The packed copy is JavaScript recovered from the native Bun executable. */
  extractBun?: boolean;
  /** Bumped when the packed copy of the same version changes, so an install of the old one is replaced. */
  packRev?: number;
  /** Arguments for a session in the project. */
  args: (model: string) => string[];
  env?: Record<string, string>;
  models: { id: string; label: string; note: string }[];
  /** Search tools it would otherwise fetch from GitHub, which the tab can't reach. */
  tools?: ToolId[];
  line: string;
  terms?: { label: string; url: string };
};

export type ToolId = "rg" | "fd";
/**
 * ripgrep and fd for the CLIs that look for them on PATH (Claude Code, pi, OpenCode), from npm, pinned like
 * the CLIs and linked into ~/.local/bin. ripgrep is VS Code's static build (MIT); fd is a
 * repackage of sharkdp's release, checked byte-for-byte against it (MIT/Apache-2.0).
 */
export const TOOLS: Record<ToolId, { tarball: string; sha512: string; file: string; download: number }> = {
  rg: {
    tarball: "https://registry.npmjs.org/@vscode/ripgrep-linux-arm64/-/ripgrep-linux-arm64-1.18.0.tgz",
    sha512: "950ff9cd31bef94d04dc8855812e043d34e7fd4e2892771a44c33918e15f398672c12e27b83df51a19076cd6250e4e42b830baf3e858274fde41ec822890c0fa",
    file: "package/bin/rg",
    download: 2_095_071,
  },
  fd: {
    tarball: "https://registry.npmjs.org/@gjuoun/fd-linux-arm64-musl/-/fd-linux-arm64-musl-10.4.2.tgz",
    sha512: "9247d98e791e7c7cbbb498d57a1dfade86355d7a7944604163d658676560ed02596177361510ab688697225cf6907f404005b12acdda425530ed36baf0ad7062",
    file: "package/bin/fd",
    download: 1_634_035,
  },
};

const OWN_DEFAULT = [{ id: "", label: "Its own default", note: "Change it with /model" }];

// No usage reports, crash uploads, feature-flag fetches or other background traffic. Bun's
// crash reporter has its own switch. The renderer's settings are added at launch.
const CLAUDE_ENV = {
  DISABLE_TELEMETRY: "1",
  DO_NOT_TRACK: "1",
  DISABLE_ERROR_REPORTING: "1",
  BUN_ENABLE_CRASH_REPORTING: "0",
  CLAUDE_CODE_WITHHOLD_PRODUCT_EVENTS: "1",
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  CLAUDE_CODE_DISABLE_FEATURE_FLAGS: "1",
  DISABLE_GROWTHBOOK: "1",
  CLAUDE_CODE_DISABLE_FEEDBACK_SURVEY: "1",
  DISABLE_FEEDBACK_COMMAND: "1",
  DISABLE_BUG_COMMAND: "1",
  DISABLE_AUTOUPDATER: "1",
  CLAUDE_CODE_DISABLE_TERMINAL_TITLE: "1",
  USE_BUILTIN_RIPGREP: "0",
};

export const CLIS: Record<CliId, Cli> = {
  claude: {
    id: "claude",
    name: "Claude Code",
    provider: "anthropic",
    // Not ANTHROPIC_API_KEY: Claude Code asks to approve that one and keeps part of it in
    // ~/.claude.json. A key helper that prints this variable keeps the key off the disk.
    keys: { anthropic: "NOVEO_ANTHROPIC_KEY" },
    version: "2.1.332",
    tarball: "https://registry.npmjs.org/@anthropic-ai/claude-code-linux-arm64-musl/-/claude-code-linux-arm64-musl-2.1.332.tgz",
    sha512: "8dd8e49092df010f4cd476d3d39b591d0a463595043d479b6305bfc6988cca965d741d253651e507d9977ce555fd450f3b42428218f5352423c618497382f808",
    download: 175_579_523,
    installed: 373_170_864,
    files: ["package/claude", "package/LICENSE.md"],
    bin: "package/claude",
    pack: true,
    extractBun: true,
    // 2: runs on the binary's own Bun (scripts/bun-runtime.mjs); revision 1 ran on the disk's and never drew.
    packRev: 2,
    // Settings, the key helper and the first-run answers are added at launch (src/harness/launch.ts).
    args: (model) => ["--model", model],
    env: CLAUDE_ENV,
    tools: ["rg"],
    models: [
      { id: "claude-opus-5-5", label: "Opus 5.5", note: "Most capable" },
      { id: "claude-sonnet-5-5", label: "Sonnet 5.5", note: "Faster" },
      { id: "claude-haiku-5-5", label: "Haiku 5.5", note: "Quickest" },
    ],
    line: "Anthropic’s CLI, on the disk’s Bun.",
    terms: { label: "Anthropic’s Commercial Terms", url: "https://www.anthropic.com/legal/commercial-terms" },
  },
  codex: {
    id: "codex",
    name: "Codex",
    provider: "openai",
    keys: { openai: "OPENAI_API_KEY" },
    version: "0.172.0",
    tarball: "https://registry.npmjs.org/@openai/codex/-/codex-0.172.0-linux-arm64.tgz",
    sha512: "a8b1f955d79390f9649d680a914d7522518ccb2c4a5e9f6f723eb99626d3dd9a783f72adee011b2b86035e50c1a96b40d3df9f1a7214a56111b3a05a368f3a0c",
    download: 178_904_250,
    installed: 390_189_928,
    // Codex alone: not the voice host and its libraries (a tab has no audio), not the code-mode
    // host (that feature is off, src/harness/launch.ts), not its ripgrep (the shared one is on PATH).
    files: ["package/vendor/aarch64-unknown-linux-musl/bin/codex"],
    pack: true,
    tools: ["rg"],
    bin: "package/vendor/aarch64-unknown-linux-musl/bin/codex",
    // The provider (its key read from the environment, so Codex never writes auth.json) and
    // the first-run answers are added at launch (src/harness/launch.ts).
    args: (model) => (model ? ["--model", model] : []),
    models: OWN_DEFAULT,
    line: "OpenAI’s CLI.",
  },
  opencode: {
    id: "opencode",
    name: "OpenCode",
    provider: null,
    keys: {
      anthropic: "ANTHROPIC_API_KEY", openai: "OPENAI_API_KEY", google: "GOOGLE_GENERATIVE_AI_API_KEY", openrouter: "OPENROUTER_API_KEY",
      deepseek: "DEEPSEEK_API_KEY", xai: "XAI_API_KEY", groq: "GROQ_API_KEY", mistral: "MISTRAL_API_KEY", moonshot: "MOONSHOT_API_KEY",
      gateway: "AI_GATEWAY_API_KEY",
    },
    version: "1.19.6",
    tarball: "https://registry.npmjs.org/opencode-linux-arm64-musl/-/opencode-linux-arm64-musl-1.19.6.tgz",
    sha512: "98429aa446b3de66178f6edbdaa5d04f475aef085500caf48688ccd443bb3b8c28eb75e22674d4567323e82dc1eaf87cca8e58ece345c2916aff6eb8fb8142c9",
    download: 77_882_144,
    installed: 218_963_048,
    files: ["package/bin/opencode"],
    pack: true,
    bin: "package/bin/opencode",
    args: (model) => (model ? ["--model", model] : []),
    env: { OPENCODE_DISABLE_AUTOUPDATE: "1" },
    models: OWN_DEFAULT,
    tools: ["rg"],
    line: "The open-source CLI from SST.",
  },
  pi: {
    id: "pi",
    name: "pi",
    provider: null,
    keys: {
      anthropic: "ANTHROPIC_API_KEY", openai: "OPENAI_API_KEY", google: "GEMINI_API_KEY", openrouter: "OPENROUTER_API_KEY",
      deepseek: "DEEPSEEK_API_KEY", xai: "XAI_API_KEY", groq: "GROQ_API_KEY", mistral: "MISTRAL_API_KEY", moonshot: "MOONSHOT_API_KEY",
      gateway: "AI_GATEWAY_API_KEY",
    },
    version: "1.7.0",
    tarball: "https://registry.npmjs.org/@earendil-works/pi-coding-agent/-/pi-coding-agent-1.7.0.tgz",
    sha512: "a2945e940d68a95fe8f9c07220231853cee8887b8809e0a48211ccaac66c0f00f3f45eaaa3c1c58681f827fc1992bead05e168afbaf2392c049a966cbac62b6c",
    download: 8_491_052,
    installed: 30_221_895,
    // The bundle runs on the disk's Node and reads its docs and examples to explain itself;
    // the rest of dist/ repeats it. Only the extension loader needs a node_modules package.
    files: ["package/package.json", "package/README.md", "package/CHANGELOG.md", "package/docs", "package/examples", "package/schemas", "package/dist/bundle"],
    // Claude Code-compatible subscription requests for ANTHROPIC_OAUTH_TOKEN. The token itself
    // comes from this browser's IndexedDB at launch; no credential is written into the extension.
    extensions: [{
      name: "pi-claude-pro",
      tarball: "https://registry.npmjs.org/pi-claude-pro/-/pi-claude-pro-1.4.7.tgz",
      sha512: "4624f20eb65523eeae761e8f2c9ba341f5be9b104d9bdeb0d707d81cfcc1bcb0004a0e4bd51f1630580f8dea058133dd8eafc7ecb9d4346e78641350e1083569",
      path: "package/extensions/pi-claude-pro",
      target: "/home/user/.pi/agent/extensions/pi-claude-pro",
    }, {
      // Pi's single-file bundle leaves its TypeScript extension loader external.
      name: "jiti",
      tarball: "https://registry.npmjs.org/jiti/-/jiti-2.7.0.tgz",
      sha512: "002ffb2687c9bd91abae779635a12725e38b531f89946b7bb4d6b4c198913d3e0c635c267ca8eddbee8eda9daecf6fac92597c39966624c36a7a47bb90a6cd81",
      path: "package/node_modules/jiti",
    }],
    pack: true,
    bin: "package/dist/bundle/cli.js",
    args: (model) => (model ? ["--model", model] : []),
    env: { PI_SKIP_VERSION_CHECK: "1" },
    models: OWN_DEFAULT,
    tools: ["rg", "fd"],
    line: "A small open-source coding agent.",
  },
};

/** The CLIs are offered. Off, fx is the only harness: no picker, no Harness settings, and a saved CLI choice runs fx. */
export const CLIS_LIVE = false;
export const HARNESSES: HarnessId[] = CLIS_LIVE ? ["fx", "claude", "codex", "opencode", "pi"] : ["fx"];
export const harnessName = (id: HarnessId) => (id === "fx" ? "fx" : CLIS[id].name);
export const isCli = (id: HarnessId): id is CliId => id !== "fx";
const PROVIDER_NAME = { anthropic: "Anthropic", openai: "OpenAI" } as const;
/** Who to connect, for a CLI with nothing to run on yet: its provider, or "a provider". */
export const connectName = (id: CliId) => {
  const p = CLIS[id].provider;
  return p ? PROVIDER_NAME[p] : "a provider";
};
/** The sentence that says what a CLI runs on. */
export const runsOn = (id: CliId) =>
  CLIS[id].provider
    ? `${CLIS[id].name} runs on ${connectName(id)} models: your ${connectName(id)} key, or a gateway that has them, like Tailscale Aperture or Vercel AI Gateway.`
    : `${CLIS[id].name} works with any provider you have a key or sign-in for, or a gateway.`;
/** "176 MB" */
export const mb = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;
