// STUB, to be replaced on merge. The runtime for packages' template parts is being written on
// another branch, which exports this same function from this same file. Until it lands, New
// project lists templates but can't make a project from one.

/** Makes a new project from one template of a package (spec: npm:… or git:…). */
export async function installTemplate(_spec: string, _templateSlug: string, _opts: { name: string; log: (l: string) => void }): Promise<void> {
  throw new Error("Not available yet");
}
