// The landing's footer, on the home page and each platform page: who makes Noveo and where, the
// licence, and the legal links.
import { FlagDots } from "./FlagDots";
import { FooterSparks } from "./FooterSparks";
import { FOOTER_SPARKS_CSS } from "./islandCss";

const GITHUB = "https://github.com/luigiplr/noveo";

export function Footer() {
  return (
    <footer className="d-foot">
      <style dangerouslySetInnerHTML={{ __html: FOOTER_SPARKS_CSS }} />
      <div className="d-made">
        <FlagDots className="d-flag" />
        <div>
          <p className="d-made-who">Made in Canada by <a href="https://luigipoole.com" target="_blank" rel="noopener">Luigi Poole</a></p>
          <p>
            <a href="https://x.com/luigiplr" target="_blank" rel="noopener">@luigiplr</a>
            <span aria-hidden> · </span>
            <a href={`${GITHUB}/blob/main/LICENSE`} target="_blank" rel="noopener">Open source, Apache-2.0</a>
          </p>
        </div>
      </div>
      <FooterSparks />
      <nav aria-label="Legal"><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href={GITHUB} target="_blank" rel="noopener">GitHub</a></nav>
    </footer>
  );
}
