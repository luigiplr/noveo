// A Noveo plugin's manifest: its package.json. A plugin is one unit with parts: tools (MCP
// servers run in the sandbox), skills, commands (slash commands), templates and design systems.
// The `noveo` key lists where each part is (globs, `!` to exclude; without it, the convention
// folders: src/plugins/parts.ts), the gallery previews, the permissions its tools ask for and the
// hosts they reach. `engines.noveo` is checked with semver against NOVEO_API_VERSION. It lists
// itself with the npm keyword or GitHub topic "noveo-plugin" ("noveo-package" before 1.1;
// src/plugins/source.ts has the two kinds of source).
//
// A tool server's own MCP prompts and skills reach the agent too. The optional, VS Code-style
// `contributes` block declares what Noveo's own surfaces show (kinds, deploy targets, backends,
// model providers, panes, commands), each pointing at a server's tools or ui:// resources.
//
// No browser APIs: this also runs in the hub's indexer (worker/hub/) and the public plugin
// pages, as well as in the tab.
import * as z from "zod";
import satisfies from "semver/functions/satisfies.js";
import validRange from "semver/ranges/valid.js";
import valid from "semver/functions/valid.js";

/** The plugin API this build of Noveo offers. A breaking change to it bumps the major. */
export const NOVEO_API_VERSION = "1.1.0";
/** The npm keyword and GitHub topic a plugin lists itself with. */
export const KEYWORD = "noveo-plugin";
/** Every keyword the hub lists by: today's, and the one plugins used before 1.1. */
export const KEYWORDS = [KEYWORD, "noveo-package"] as const;

// --- permissions ---------------------------------------------------------------------------

export const PERMISSIONS = ["files:read", "files:write", "guest:exec", "net", "storage", "secrets:request", "hooks", "preview:read", "preview:style", "model"] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** Each permission in plain words, for the permission sheet and the public pages. */
export const PERMISSION_TEXT: Record<Permission, { label: string; detail: string }> = {
  "files:read": { label: "Read your project's files", detail: "It can open any file in the project you have open." },
  "files:write": { label: "Change your project's files", detail: "It can create, edit and delete files in the open project." },
  "guest:exec": { label: "Run commands in Linux", detail: "It can run shell commands in the tab's Linux, with the same reach as the agent." },
  net: { label: "Talk to the sites it names", detail: "It can send requests from this browser to the hosts it names:" },
  storage: { label: "Keep its own settings", detail: "It can save a little data of its own in this browser." },
  "secrets:request": { label: "Ask you for keys", detail: "It can ask you to type an API key or token." },
  hooks: { label: "Follow what the agent does", detail: "It's told when the agent uses a tool, a turn ends, a file is saved or the preview loads, and it can stop a tool call or add a note to what the agent sees." },
  "preview:read": { label: "See your preview", detail: "It can read the page in the preview and take screenshots of it." },
  "preview:style": { label: "Restyle your preview", detail: "It can add CSS to the page in the preview while it's installed. Your files don't change." },
  model: { label: "Use your AI model", detail: "It can ask the model you picked for an answer. That uses your key or your Noveo credits." },
};

// --- schema --------------------------------------------------------------------------------

/** Ids inside a manifest: lowercase letters, digits and hyphens. */
const id = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/, "Use lowercase letters, digits and hyphens.");
/** A tool on the extension's MCP server. */
const tool = z.string().regex(/^[A-Za-z0-9_.-]{1,64}$/, "Name a tool on the plugin's MCP server.");
const label = z.string().trim().min(1).max(60);
const hint = z.string().trim().max(160);
/** A host the extension may reach: example.com, or *.example.com for its subdomains. No paths, ports or schemes. */
const HostSchema = z
  .string()
  .toLowerCase()
  .regex(/^(\*\.)?(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/, "Name a public host, like api.example.com.");
/** A file inside the package (the bundle, the icon): relative, no `..`. */
const packagePath = z
  .string()
  .regex(/^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[\w@./+-]{1,200}$/, "Use a path inside the package.");

const start = z.object({ id, label, hint: hint.default(""), cta: label.default("Create"), tool: tool.optional() });

const KindSchema = z.object({
  id,
  label,
  hint: hint.default(""),
  /** Ways to start one; each runs the named tool, which sets the project up. */
  starts: z.array(start).min(1).max(8),
});

const TemplateSchema = z.object({
  id,
  label,
  description: hint.default(""),
  /** The project kind it makes ("next", or a kind this extension contributes). */
  kind: z.string().min(1).max(48).default("next"),
  /** A preview image inside the package. */
  image: packagePath.optional(),
  /** Sets the new project up; without one, Noveo copies the template's folder from the package. */
  tool: tool.optional(),
  /** The folder inside the package that holds the template's files. */
  files: packagePath.optional(),
}).refine((t) => t.tool || t.files, { message: "A template needs a tool or a files folder." });

const DeployTargetSchema = z.object({
  id,
  label,
  blurb: hint.default(""),
  /** Serves the app at a link (Publish and Keep in sync use it); false for a download. */
  host: z.boolean().default(true),
  needsAccount: z.boolean().default(true),
  nameMax: z.number().int().min(8).max(63).default(58),
  /** Runs the deploy: gets the project's files through the host server and returns { url }. */
  tool,
});

const BackendSchema = z.object({
  id,
  label,
  tokenUrl: z.url({ protocol: /^https$/ }).optional(),
  envNames: z.array(z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/)).max(16).default([]),
  /** Links the project (returns its variables); and run_sql's runner. */
  connect: tool,
  sql: tool.optional(),
});

const ModelSchema = z.object({
  id: z.string().min(1).max(120),
  label: label.optional(),
  context: z.number().int().positive().optional(),
  vision: z.boolean().optional(),
});

/** A model provider, declared only: Noveo's own client calls it, so it runs no code. */
const ProviderSchema = z.object({
  id,
  label,
  /** An OpenAI-compatible (chat completions) or Anthropic Messages API. */
  api: z.enum(["openai", "anthropic"]).default("openai"),
  baseUrl: z.url({ protocol: /^https$/ }),
  auth: z.discriminatedUnion("type", [
    z.object({ type: z.literal("bearer") }),
    z.object({ type: z.literal("header"), header: z.string().regex(/^[A-Za-z0-9-]{1,64}$/) }),
    z.object({ type: z.literal("none") }),
  ]).default({ type: "bearer" }),
  keyUrl: z.url({ protocol: /^https$/ }).optional(),
  models: z.array(ModelSchema).min(1).max(200),
});

const PaneSchema = z.object({
  id,
  title: label,
  /** The MCP App (ext-apps) resource it shows. */
  resource: z.string().regex(/^ui:\/\/[\w./-]{1,200}$/, "A pane is a ui:// resource."),
  icon: packagePath.optional(),
});

/** A composer command: runs one of the server's MCP prompts. */
const CommandSchema = z.object({
  id,
  description: hint,
  prompt: z.string().min(1).max(64),
});

/** What a hook is told about (src/plugins/hooks.ts has what each one carries and may answer). */
const HOOK_EVENTS = ["tool:before", "tool:after", "turn:end", "file:saved", "project:open", "preview:load"] as const;
export type HookEvent = (typeof HOOK_EVENTS)[number];

/** A hook: the server's tool Noveo calls when the event happens. Needs the hooks permission. */
const HookSchema = z.object({
  event: z.enum(HOOK_EVENTS),
  tool,
  /** For tool events: which of the agent's tools, as a regular expression on its name ("write_file|edit_file"). */
  match: z.string().max(200).refine((r) => { try { return RegExp(r) instanceof RegExp; } catch { return false; } }, "Not a regular expression.").optional(),
});

/** One setting the person can change, shown as a field on the plugin's row in Settings → Plugins. */
const SettingSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("string"), title: label, description: hint.optional(), default: z.string().max(2000).optional(), enum: z.array(z.string().max(100)).min(1).max(32).optional(), secret: z.boolean().optional() }),
  z.object({ type: z.literal("number"), title: label, description: hint.optional(), default: z.number().optional(), minimum: z.number().optional(), maximum: z.number().optional() }),
  z.object({ type: z.literal("boolean"), title: label, description: hint.optional(), default: z.boolean().optional() }),
]);

/** Something the person can run from the command menu: calls the tool with no arguments. */
const ActionSchema = z.object({ id, label, tool, hint: hint.default("") });

const ContributesSchema = z.object({
  kinds: z.array(KindSchema).max(8).default([]),
  templates: z.array(TemplateSchema).max(64).default([]),
  deployTargets: z.array(DeployTargetSchema).max(8).default([]),
  /** Declared for what's coming: Noveo doesn't offer a plugin's backends or model providers yet. */
  backends: z.array(BackendSchema).max(8).default([]),
  providers: z.array(ProviderSchema).max(8).default([]),
  panes: z.array(PaneSchema).max(8).default([]),
  commands: z.array(CommandSchema).max(32).default([]),
  hooks: z.array(HookSchema).max(32).default([]),
  settings: z.record(z.string().regex(/^[a-zA-Z][\w.-]{0,47}$/, "Name a setting with letters, digits, dots, dashes and underscores."), SettingSchema).refine((o) => Object.keys(o).length <= 32, "Up to 32 settings.").default({}),
  actions: z.array(ActionSchema).max(16).default([]),
});

const CATEGORIES = ["deploy", "backend", "models", "templates", "design", "testing", "data", "productivity", "other"] as const;

/**
 * Where a package's parts are: paths or globs relative to the package root, gitignore-style,
 * with `!` to leave some out (src/plugins/parts.ts). Absent: the convention folders.
 */
const Patterns = z.array(z.string().min(1).max(200).regex(/^!?(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[^\0\\]+$/, "Use a path or glob inside the plugin.")).max(64);

/**
 * What a plugin is made of. Tools are MCP servers (an ES module bundle run in its own sandboxed
 * frame); skills, commands, templates and design systems are files and run no code.
 */
export const PART_KINDS = ["tools", "skills", "commands", "templates", "design"] as const;
export type PartKind = (typeof PART_KINDS)[number];

/**
 * The names plugins published before 1.1 use, read as today's: `extensions` are tools,
 * `prompts` are commands and `themes` are design systems. Manifests, the parts kept with an
 * installed plugin, its part filter and the hub's index all go through this.
 */
export const LEGACY_KINDS: Readonly<Record<string, PartKind>> = { extensions: "tools", prompts: "commands", themes: "design" };

/** An object keyed by part kind, with legacy keys moved to today's (a today's key wins). */
export function withPartKinds<T>(o: Record<string, T> | undefined): Partial<Record<PartKind, T>> & Record<string, T> {
  // Other keys (a manifest's displayName, image) pass through as they are.
  const out: Partial<Record<PartKind, T>> & Record<string, T> = {};
  if (!o) return out;
  for (const [k, v] of Object.entries(o)) {
    const kind = LEGACY_KINDS[k];
    if (kind) { if (o[kind] === undefined) out[kind] = v; } else if (v !== undefined || !(k in out)) out[k] = v;
  }
  return out;
}

const NoveoBlockSchema = z.preprocess((v) => (v && typeof v === "object" && !Array.isArray(v) ? withPartKinds(v as Record<string, unknown>) : v), z.object({
  /** MCP servers: ES module bundles, each run in its own sandboxed frame (`extensions` before 1.1). */
  tools: Patterns.optional(),
  /** Folders holding a SKILL.md whose name is the folder's (src/plugins/pluginSkills.ts). */
  skills: Patterns.optional(),
  /** Slash commands: a Markdown file each, with $ARGUMENTS (src/plugins/prompts.ts; `prompts` before 1.1). */
  commands: Patterns.optional(),
  /** Project templates: a folder each, described by a template.json in it (src/plugins/templates.ts). */
  templates: Patterns.optional(),
  /** Design systems for the apps people build, not for Noveo: a JSON file each (src/plugins/themes.ts; `themes` before 1.1). */
  design: Patterns.optional(),
  /** Gallery previews and the changelog, shown on its page. */
  image: packagePath.optional(),
  video: packagePath.optional(),
  changelogPath: packagePath.optional(),
  displayName: label.optional(),
  categories: z.array(z.enum(CATEGORIES)).max(3).default([]),
  permissions: z.array(z.enum(PERMISSIONS)).max(PERMISSIONS.length).default([]),
  /** Hosts for `net` (and the frames' own connections). */
  net: z.array(HostSchema).max(32).default([]),
}));

const ManifestSchema = z
  .object({
    name: z.string().regex(/^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/, "Not an npm package name.").max(214),
    version: z.string().refine((v) => valid(v) !== null, "Not a semver version."),
    description: z.string().max(500).default(""),
    license: z.string().max(100).optional(),
    homepage: z.url({ protocol: /^https?$/ }).optional(),
    repository: z.union([z.string(), z.object({ type: z.string().optional(), url: z.string(), directory: z.string().optional() })]).optional(),
    author: z.union([z.string(), z.object({ name: z.string(), url: z.string().optional(), email: z.string().optional() })]).optional(),
    keywords: z.array(z.string()).default([]),
    engines: z.object({ noveo: z.string().refine((r) => validRange(r) !== null, "engines.noveo isn't a semver range.") }).loose(),
    /** Libraries the host provides (the SDK, ext-apps): never bundled twice. */
    peerDependencies: z.record(z.string(), z.string()).optional(),
    noveo: NoveoBlockSchema.default(NoveoBlockSchema.parse({})),
    contributes: ContributesSchema.default(ContributesSchema.parse({})),
  })
  .loose()
  .superRefine((m, ctx) => {
    const p = m.noveo.permissions;
    if (p.includes("net") && !m.noveo.net.length) ctx.addIssue({ code: "custom", path: ["noveo", "net"], message: "The net permission needs the hosts it reaches." });
    const c = m.contributes;
    const needsServer = c.kinds.length + c.templates.filter((t) => t.tool).length + c.deployTargets.length + c.backends.length + c.panes.length + c.commands.length + c.hooks.length + c.actions.length;
    if (c.hooks.length && !p.includes("hooks")) ctx.addIssue({ code: "custom", path: ["noveo", "permissions"], message: "Hooks need the hooks permission." });
    if (needsServer && m.noveo.tools?.length === 0) ctx.addIssue({ code: "custom", path: ["noveo", "tools"], message: "Contributions that run tools need a tool server." });
    for (const key of ["kinds", "templates", "deployTargets", "backends", "providers", "panes", "commands", "actions"] as const) {
      const seen = new Set<string>();
      c[key].forEach((x: { id: string }, i: number) => {
        if (seen.has(x.id)) ctx.addIssue({ code: "custom", path: ["contributes", key, i, "id"], message: `${x.id} is used twice.` });
        seen.add(x.id);
      });
    }
  });

export type Manifest = z.infer<typeof ManifestSchema>;
export type Contributes = Manifest["contributes"];

export type ManifestResult = { ok: true; manifest: Manifest } | { ok: false; errors: string[] };

/** Checks a package.json as an extension manifest. Errors read "contributes.panes.0.resource: …". */
export function parseManifest(pkg: unknown): ManifestResult {
  const r = ManifestSchema.safeParse(pkg);
  if (r.success) return { ok: true, manifest: r.data };
  return { ok: false, errors: r.error.issues.map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message)) };
}

/** Whether this Noveo runs it (engines.noveo against NOVEO_API_VERSION). */
export const isCompatible = (m: Pick<Manifest, "engines">, api = NOVEO_API_VERSION) => satisfies(api, m.engines.noveo, { includePrerelease: true });

/** What a manifest asks for: its permissions and its hosts. */
export type Grant = { permissions: Permission[]; net: string[] };
export const requested = (m: Manifest): Grant => ({ permissions: [...m.noveo.permissions], net: [...m.noveo.net] });

/**
 * What `next` asks for beyond `granted`: an update that widens either needs the person's
 * say-so again. Empty lists mean nothing new.
 */
export function widened(granted: Grant, next: Grant): Grant {
  // A host is covered by itself, or by a granted *.parent (which also covers a narrower *.sub.parent).
  const covered = (h: string) => granted.net.includes(h) || granted.net.some((g) => g.startsWith("*.") && h.replace(/^\*/, "").endsWith(g.slice(1)));
  return {
    permissions: next.permissions.filter((p) => !granted.permissions.includes(p)),
    net: next.net.filter((h) => !covered(h)),
  };
}

/** Whether `host` is one of `allowed` (example.com, or any subdomain of it under *.example.com). */
export function hostAllowed(host: string, allowed: readonly string[]): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  return allowed.some((a) => (a.startsWith("*.") ? h.endsWith(a.slice(1)) : h === a));
}
