// The marketing pages' footer (home, each platform page, /agents): the mark and a line on what
// Noveo is, the other marketing pages in columns, then who makes it, the licence and the legal
// links. Hovered links spark (FooterSparks.tsx).
import type { CSSProperties } from "react";
import { Mark } from "@/components/factory/Mark";
import { FlagDots } from "./FlagDots";
import { FooterSparks } from "./FooterSparks";
import { FOOTER_SPARKS_CSS } from "./islandCss";
import { PLATFORMS } from "./platforms";

const GITHUB = "https://github.com/luigiplr/noveo";
const RELEASES = `${GITHUB}/releases/latest`;

const LICENCE = `${GITHUB}/blob/main/LICENSE`;

// [heading, links]: a third item marks a link that opens elsewhere. "Build" is drawn on its own,
// every platform page with its mark, in a square grid.
const COLUMNS: Array<[string, Array<[string, string, boolean?]>]> = [
  ["Noveo", [["Open the app", "/app"], ["Agents", "/agents"], ["Plugins", "/plugins"], ["Noveo Relay", RELEASES, true]]],
  ["Project", [["GitHub", GITHUB, true], ["llms.txt", "/llms.txt"], ["Terms", "/terms"], ["Privacy", "/privacy"]]],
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
          <a className="d-btn ghost d-foot-cta" href="/app">Start building, no sign-up</a>
        </div>
        <nav aria-label="Build" className="d-foot-col d-foot-build">
          <h2>Build</h2>
          <ul>
            {PLATFORMS.map((p) => (
              <li key={p.slug}>
                <a href={`/build/${p.slug}`} style={{ "--brand": `#${p.icon.hex}` } as CSSProperties}>
                  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={p.icon.path} /></svg>
                  {p.name}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        {COLUMNS.map(([title, links]) => (
          <nav key={title} aria-label={title} className="d-foot-col">
            <h2>{title}</h2>
            <ul>
              {links.map(([label, href, out]) => (
                <li key={href}>
                  {out ? (
                    <a href={href} target="_blank" rel="noopener">{label}<span className="d-ext" aria-hidden="true">↗</span></a>
                  ) : (
                    <a href={href}>{label}</a>
                  )}
                </li>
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
        <p>Free and open source, <a href={LICENCE} target="_blank" rel="noopener">Apache-2.0</a></p>
      </div>
      <FooterSparks />
    </footer>
  );
}
