// Project kinds: what a project is (a Next.js app by default), and the ways one can start.
// Next.js is built in and registered here; other kinds (WordPress, more Node frameworks, an
// extension's) register beside it, and the New project dialog lists them in registry order.
// Data only; the dialog picks each start's icon by its id.
import { Registry } from "./registry";

/** A kind's id: "next", or another registered one. */
export type ProjectKind = string;

/** One way to start a project of a kind: a starter, an import, a template. */
export type ProjectStart = { id: string; label: string; hint: string; cta: string };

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
    { id: "github", label: "GitHub repo", hint: "One of yours or any public repo", cta: "Choose repo" },
    { id: "folder", label: "Folder", hint: "A project from this computer", cta: "Choose folder" },
  ],
});

/** A project's kind, falling back to Next.js for one without (or with a kind no longer installed). */
export const kindOf = (kind: ProjectKind | undefined) => projectKinds.get(kind ?? DEFAULT_KIND) ?? projectKinds.get(DEFAULT_KIND)!;
