// noveo.dev/packages: the package catalog. The site is a static export, so this is prerendered
// from the hub index at build (src/landing/hub/data.ts); PackagesBrowser applies the URL's
// ?q=&type=&sort=&page= in the browser and refreshes from hub.noveo.dev.
import { PART_KINDS } from "@/plugins/manifest";
import { hubEntries } from "@/landing/hub/data";
import { keywords, openGraph } from "@/seo";
import { GUIDE, HubShell, Sky } from "@/landing/hub/HubShell";
import { CatalogControls, PackagesBrowser } from "@/landing/hub/PackagesBrowser";

const title = "Packages for Noveo";
const description = "Templates, extensions, skills, prompts and themes for Noveo, listed by their authors. Install one with a link.";
export const metadata = { title, description, alternates: { canonical: "/packages" }, keywords: keywords("Noveo packages", "project templates", "AI agent skills", "prompts", "extensions", "themes"), openGraph: openGraph(title, description, "/packages") };

const STARTER = "https://github.com/luigiplr/noveo/tree/main/packages/noveo-saas-starter";

export default async function Packages() {
  const all = await hubEntries();
  return (
    <HubShell>
      <Sky kind="catalog">
        <div className="hub-wrap hub-hero">
          <h1 className="serif">Start from more, add what you need</h1>
          <p>Templates, extensions, skills and themes for Noveo, made by people who build with it. Each one asks before it reaches anything.</p>
          <CatalogControls kinds={PART_KINDS} />
        </div>
      </Sky>

      <main id="main" className="hub-wrap hub-main">
        <PackagesBrowser initial={all} />

        <section className="hub-card hub-publish" aria-labelledby="publish">
          <div>
            <h2 id="publish" className="serif">Publish yours</h2>
            <p>Put templates, skills, prompts, themes or extensions in folders of those names, add the keyword noveo-package and publish to npm. It shows up here about half an hour later.</p>
            <div className="hub-btns">
              <a className="d-btn" href={GUIDE}>Read the guide</a>
              <a className="d-btn ghost" href={STARTER}>See the starter&apos;s source</a>
            </div>
          </div>
          <pre aria-label="A package's folders">{`my-package/
  package.json   "keywords": ["noveo-package"]
  templates/
  skills/
  prompts/
  themes/
  extensions/`}</pre>
        </section>
      </main>
    </HubShell>
  );
}
