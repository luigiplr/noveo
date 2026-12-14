// noveo.dev/packages: the package catalog. The site is a static export, so this is prerendered
// from the hub index at build (src/landing/hub/data.ts); PackagesBrowser applies the URL's
// ?q=&type=&sort=&page= in the browser and refreshes from hub.noveo.dev.
import { hubEntries } from "@/landing/hub/data";
import { HubShell } from "@/landing/hub/HubShell";
import { PackagesBrowser } from "@/landing/hub/PackagesBrowser";

export const metadata = {
  title: "Packages for Noveo",
  description: "Extensions, skills, templates, prompts and themes for Noveo, listed by their authors. Install one with a link.",
  alternates: { canonical: "/packages" },
};

export default async function Packages() {
  const all = await hubEntries();
  return (
    <HubShell>
      <section>
        <h1>Packages</h1>
        <p className="lede">Extensions, skills, templates, prompts and themes for Noveo. Each is made by its author and installs with a link. Noveo asks you before it reaches anything.</p>
      </section>
      <PackagesBrowser initial={all} />
    </HubShell>
  );
}
