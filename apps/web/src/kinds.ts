// Project kinds: what a project is (a Next.js app by default), and the ways one can start.
// Next.js is built in and registered here; other kinds (WordPress, more Node frameworks, an
// extension's) register beside it, and the New project dialog lists them in registry order.
// Data only; the dialog picks each start's icon by its id.
import { FRAMEWORKS } from "./frameworks";
import { Registry } from "./registry";

/** A kind's id: "next", or another registered one. */
export type ProjectKind = string;

/**
 * One way to start a project of a kind: a starter, an import, a template. `existing`: it brings
 * in something that already exists (a repo, a folder, a live site, a backup); the dialog groups
 * those apart from the new ones.
 */
export type ProjectStart = { id: string; label: string; hint: string; cta: string; existing?: boolean };

export type ProjectKindDef = {
  id: ProjectKind;
  label: string;
  hint: string;
  starts: ProjectStart[];
};

export const projectKinds = new Registry<ProjectKindDef>("project kind");

/** A project without a kind is a Next.js app. */
export const DEFAULT_KIND: ProjectKind = "next";

projectKinds.register({
  id: "next",
  label: "Next.js",
  hint: "Full-stack React",
  starts: [
    { id: "starter", label: "Starter app", hint: "A small app to build on", cta: "Create" },
    { id: "github", label: "GitHub repo", hint: "One of yours or any public repo", cta: "Choose repo", existing: true },
    { id: "folder", label: "Folder", hint: "A project from this computer", cta: "Choose folder", existing: true },
  ],
});

// WordPress: a site's code, run by Playground on its own origin (src/wp/).
projectKinds.register({
  id: "wordpress",
  label: "WordPress",
  hint: "Plugins, themes",
  starts: [
    { id: "plugin", label: "Plugin", hint: "A plugin with a test site around it", cta: "Create" },
    { id: "theme", label: "Theme", hint: "A block theme, active from the start", cta: "Create" },
    { id: "empty", label: "Empty site", hint: "A fresh install to try things on", cta: "Create" },
    { id: "live", label: "Live site", hint: "Pull a copy, push changes back", cta: "Connect site", existing: true },
    { id: "backup", label: "Backup file", hint: "A .zip, .wpress or .sql file", cta: "Choose backup", existing: true },
  ],
});

// The other Node frameworks (src/frameworks.ts), each from its starter.
for (const f of Object.values(FRAMEWORKS)) {
  projectKinds.register({ id: f.kind, label: f.label, hint: f.hint, starts: [{ id: "starter", label: "Starter app", hint: "A small page to build on", cta: "Create" }] });
}

/** A project's kind, falling back to Next.js for one without (or with a kind no longer installed). */
export const kindOf = (kind: ProjectKind | undefined) => projectKinds.get(kind ?? DEFAULT_KIND) ?? projectKinds.get(DEFAULT_KIND)!;
