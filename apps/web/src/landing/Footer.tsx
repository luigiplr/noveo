// The marketing pages' footer (home, each platform page, /agents): the mark and a line on what
// Noveo is, the other marketing pages in columns, then who makes it, the licence and the legal
// links. Hovered links spark (FooterSparks.tsx).
import { Mark } from "@/components/factory/Mark";
import { FlagDots } from "./FlagDots";
import { FooterSparks } from "./FooterSparks";
import { FOOTER_SPARKS_CSS } from "./islandCss";
import { PLATFORMS } from "./platforms";

const GITHUB = "https://github.com/luigiplr/noveo";
const RELEASES = `${GITHUB}/releases/latest`;

const COLUMNS: Array<[string, Array<[string, string, boolean?]>]> = [
  ["Build", PLATFORMS.map((p) => [p.name, `/build/${p.slug}`])],
  ["Noveo", [["Open the app", "/app"], ["Agents", "/agents"], ["Plugins", "/plugins"], ["Noveo Relay", RELEASES, true], ["llms.txt", "/llms.txt"]]],
  ["Source", [["GitHub", GITHUB, true], ["Licence", `${GITHUB}/blob/main/LICENSE`, true], ["Terms", "/terms"], ["Privacy", "/privacy"]]],
];

export function Footer() {
  return (
    <footer className="d-foot">
      <style dangerouslySetInnerHTML={{ __html: FOOTER_SPARKS_CSS }} />
      <div className="d-foot-top">
        <div className="d-foot-brand">
          <a className="d-logo" href="/" aria-label="noveo.dev home">
            <span className="d-mark" aria-hidden="true"><Mark className="d-mark-svg" color /></span>
            <span aria-hidden="true">noveo<b>.</b>dev</span>
          </a>
          <p>Apps built by an agent, in a tab in your browser.</p>
          <a className="d-foot-dl" href="/app">Start building, no sign-up</a>
        </div>
        {COLUMNS.map(([title, links]) => (
          <nav key={title} aria-label={title} className="d-foot-col">
            <h2>{title}</h2>
            <ul>
              {links.map(([label, href, out]) => (
                <li key={href}><a href={href} {...(out ? { target: "_blank", rel: "noopener" } : {})}>{label}</a></li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="d-foot-bar">
        <div className="d-made">
          <FlagDots className="d-flag" />
          <p>
            <span className="d-made-who">Made in Canada by <a href="https://luigipoole.com" target="_blank" rel="noopener">Luigi Poole</a></span>
            <span aria-hidden> · </span>
            <a href="https://x.com/luigiplr" target="_blank" rel="noopener">@luigiplr</a>
          </p>
        </div>
        <p>Free and open source, Apache-2.0</p>
      </div>
      <FooterSparks />
    </footer>
  );
}
