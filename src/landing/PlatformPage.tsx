"use client";
// noveo.dev/build/<slug>: a page per stack (platforms.ts), in the homepage's own look: the hero's
// ridges at dusk with the stack's logo drawn in points beside the copy, what it does here, how it
// runs (a 3D stack of points), where a project starts, and the other stacks. Its pictures share
// one three.js renderer (platformScenes.js), loaded after the page has painted; without WebGL the
// page reads the same, the logo drawn plainly. "Start" opens the app with the stack picked.
import { useEffect, useRef, useState } from "react";
import "@fontsource/spectral/300.css";
import "@fontsource/spectral/400.css";
import { Archive, FolderInput, GitBranch, Globe, LayoutGrid, LayoutTemplate, Link2, Plug, Sparkles, Upload, type LucideIcon } from "lucide-react";
import { siBrave, siDuckduckgo, siFirefoxbrowser, siGithub, siGooglechrome, siOpera, siSafari, siVivaldi } from "simple-icons";
import { Mark } from "@/components/factory/Mark";
import { CSS } from "./landingCss";
import { PLATFORM_CSS } from "./platformCss";
import { PLATFORMS, platformBySlug } from "./platforms";

/** The same icons New project shows beside each start (src/components/factory/wp/NewProjectDialog.tsx). */
const START_ICONS: Record<string, LucideIcon> = {
  "Starter app": Sparkles, Template: LayoutGrid, "GitHub repo": GitBranch, Folder: FolderInput,
  "New plugin": Plug, "New theme": LayoutTemplate, "Empty site": Globe, "Your live site": Link2, "Backup file": Archive,
};

const GITHUB = "https://github.com/luigiplr/noveo";

function Glyph({ d, className }: { d: string; className?: string }) {
  return <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}><path d={d} /></svg>;
}
const ARROW = <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 8h9M8.5 4l4 4-4 4" /></svg>;
const Arrow = () => <span className="arr" aria-hidden="true">{ARROW}{ARROW}</span>;
const RIDGES = (
  <svg className="d-ridges" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <path d="M0 630C110 600 190 618 300 590C400 565 470 605 590 578C700 554 770 522 880 556C990 590 1080 548 1190 566C1290 582 1370 556 1440 570V900H0Z" fill="#8a96a6" />
    <path d="M0 680C90 660 170 630 280 654C390 678 450 640 560 658C680 678 760 630 870 618C980 606 1050 660 1160 644C1270 628 1350 666 1440 648V900H0Z" fill="#66788c" />
    <path d="M0 738C120 710 210 730 330 700C430 676 520 720 640 710C760 700 830 670 950 692C1070 714 1150 680 1260 698C1340 710 1400 698 1440 704V900H0Z" fill="#43576b" />
    <path d="M0 800C100 786 200 760 320 776C440 792 520 760 640 770C770 782 860 746 980 760C1100 774 1200 750 1310 764C1370 772 1410 766 1440 768V900H0Z" fill="#27384a" />
    <path d="M0 862C140 840 260 856 400 834C540 812 640 848 780 840C920 832 1020 812 1160 830C1280 846 1370 830 1440 836V900H0Z" fill="#0a0b0c" />
  </svg>
);

/** By slug, not the platform itself: the route would otherwise send every icon's whole SVG to
 *  the page as a prop. The route has already checked the slug. */
const WINDOW = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><rect x="2.5" y="4" width="19" height="16" rx="2.5" /><path d="M2.5 8.5h19" /><circle cx="5.5" cy="6.25" r=".6" fill="currentColor" stroke="none" /><circle cx="7.75" cy="6.25" r=".6" fill="currentColor" stroke="none" /></svg>
);

/** The browser this page is open in, by name with its logo; a window and "Your browser" until
 *  it's known (the page is prerendered) or when it isn't one we have a logo for. Edge has no
 *  logo in simple-icons, so it gets the window and its name; Arc reads as Chrome. */
function useBrowser(): { name: string; path?: string } | null {
  const [b, setB] = useState<{ name: string; path?: string } | null>(null);
  useEffect(() => {
    const ua = navigator.userAgent;
    const nav = navigator as Navigator & { brave?: { isBrave(): Promise<boolean> } };
    const pick = (): { name: string; path?: string } | null =>
      /Edg(A|iOS)?\//.test(ua) ? { name: "Edge" }
      : /OPR\/|Opera/.test(ua) ? { name: "Opera", path: siOpera.path }
      : /Vivaldi/.test(ua) ? { name: "Vivaldi", path: siVivaldi.path }
      : /Ddg\//.test(ua) ? { name: "DuckDuckGo", path: siDuckduckgo.path }
      : /Firefox\/|FxiOS/.test(ua) ? { name: "Firefox", path: siFirefoxbrowser.path }
      : /Chrome\/|CriOS/.test(ua) ? { name: "Chrome", path: siGooglechrome.path }
      : /Safari\//.test(ua) ? { name: "Safari", path: siSafari.path }
      : null;
    setB(pick());
    // Brave says it's Chrome in its user agent; it answers this instead.
    void nav.brave?.isBrave().then((yes) => { if (yes) setB({ name: "Brave", path: siBrave.path }); }).catch(() => {});
  }, []);
  return b;
}

function BrowserMark() {
  const b = useBrowser();
  return <>{b?.path ? <Glyph d={b.path} /> : WINDOW}{b?.name ?? "Your browser"}</>;
}

export function PlatformPage({ slug }: { slug: string }) {
  const p = platformBySlug(slug) ?? PLATFORMS[0];
  const root = useRef<HTMLDivElement>(null);
  const start = `/app?stack=${encodeURIComponent(p.kind)}`;
  useEffect(() => {
    let gone = false, scenes: { dispose(): void } | null = null;
    const go = () => void import("./platformScenes.js").then(({ mountPlatformScenes }) => {
      if (!gone && root.current) scenes = mountPlatformScenes(root.current, { mark: p.icon.path, hex: p.icon.hex, runtimeMark: p.runtime.icon.path, runtimeHex: p.runtime.icon.hex, shape: p.shape });
    });
    const idle = (window as Window & { requestIdleCallback?: (f: () => void) => number }).requestIdleCallback;
    if (idle) idle(go); else setTimeout(go, 200);
    return () => { gone = true; scenes?.dispose(); };
  }, [p]);

  return (
    <div ref={root} className="landing dusk" data-tone="dark">
      <style dangerouslySetInnerHTML={{ __html: CSS + PLATFORM_CSS }} />
      <a className="skip" href="#main">Skip to content</a>

      <nav className="d-nav p-nav" aria-label="Main">
        <a className="d-logo" href="/" aria-label="noveo.dev home">
          <span className="d-mark" aria-hidden="true"><Mark className="d-mark-svg" color /></span>
          <span aria-hidden="true">noveo<b>.</b>dev</span>
        </a>
        <div className="d-links">
          <a href="#what">What you get</a>
          <a href="#run">How it runs</a>
          <a href="#stacks">Stacks</a>
        </div>
        <div className="d-actions">
          <a className="d-gh" href={GITHUB} target="_blank" rel="noopener" aria-label="Noveo on GitHub"><Glyph d={siGithub.path} /></a>
          <a className="d-btn fun" href={start}>Start building<Arrow /></a>
        </div>
      </nav>

      <header className="d-hero p-hero">
        {RIDGES}
        <canvas className="l-scene d-sky" data-scene="bRidge" aria-hidden="true" />
        <canvas className="l-scene d-sky d-stars" data-scene="bStars" aria-hidden="true" />
        <div className="p-grid">
          <div className="p-copy">
            <h1>{p.title}</h1>
            <p>{p.lede}</p>
            <a className="d-btn big fun" href={start}>Start a {p.name} project<Arrow /></a>
            <p className="d-note">Free and open source. No sign-up.</p>
          </div>
          <div className="p-logo" data-lean="">
            <span className="p-still"><Glyph d={p.icon.path} /></span>
            <canvas className="l-scene" data-scene="pLogo" role="img" aria-label={`The ${p.name} logo, drawn in points`} />
          </div>
        </div>
        <ul className="p-runs" aria-label="What runs it, in your tab">
          <li><Glyph d={p.icon.path} />{p.name}</li>
          <li><Glyph d={p.runtime.icon.path} />{p.runtime.name}</li>
          <li><BrowserMark /></li>
        </ul>
      </header>

      <main id="main">
        <section id="what" className="d-s" aria-labelledby="what-title">
          <div className="d-head">
            <h2 id="what-title">What you get with {p.name}</h2>
            <p>Describe it and the agent builds it, using the AI you already pay for.</p>
          </div>
          <ul className="d-caps">
            {p.caps.map(([b, s]) => <li key={b}><b>{b}</b><span>{s}</span></li>)}
          </ul>
        </section>

        <section id="run" className="d-s d-split" aria-labelledby="run-title">
          <div className="d-copy">
            <h2 id="run-title">How it runs</h2>
            <p>Nothing runs on our servers. All four layers run in your tab.</p>
            <ul className="d-list">
              <li><b>Your app</b><span>The page you asked for</span></li>
              <li><b>{p.name}</b><span>Its dev server</span></li>
              <li><b>{p.runtime.name}</b><span>{p.runtime.name === "PHP" ? "Through WordPress Playground" : "As you'd run it locally"}</span></li>
              <li><b>Linux</b><span>A real OS, in WebAssembly</span></li>
            </ul>
          </div>
          <div className="d-scene tall" data-lean=""><canvas className="l-scene" data-scene="pRun" aria-hidden="true" /></div>
        </section>

        <section id="start" className="d-s" aria-labelledby="start-title">
          <div className="d-head">
            <h2 id="start-title">Where it starts</h2>
            <p>Pick one in New project.</p>
          </div>
          <ul className="p-starts">
            {p.starts.map(([b, s]) => {
              const Icon = START_ICONS[b] ?? Sparkles;
              return (
                <li key={b}>
                  <a href={start}>
                    <span className="p-ico" aria-hidden="true"><Icon /></span>
                    <b>{b}</b>
                    <span>{s}</span>
                  </a>
                </li>
              );
            })}
          </ul>
          <div className="p-after">
            <p className="p-ship"><Upload aria-hidden="true" />{p.ship}</p>
            {p.note && <p>{p.note}</p>}
          </div>
        </section>

        <section id="stacks" className="d-s" aria-labelledby="stacks-title">
          <div className="d-head">
            <h2 id="stacks-title">Other stacks</h2>
            <p>Each project picks its own.</p>
          </div>
          <ul className="p-stacks" aria-label="Stacks">
            {PLATFORMS.map((s) => (
              <li key={s.slug} aria-current={s.slug === p.slug ? "page" : undefined}>
                <a href={`/build/${s.slug}`}><Glyph d={s.icon.path} />{s.name}</a>
              </li>
            ))}
          </ul>
        </section>

        <section className="d-close close p-close" aria-labelledby="close-title">
          <svg viewBox="0 380 1440 180" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 440C140 410 260 430 400 404C540 380 640 420 780 410C920 400 1020 376 1160 398C1280 416 1370 398 1440 406V560H0Z" fill="#5f7389" />
            <path d="M0 486C120 470 220 448 340 462C460 476 540 448 660 458C790 470 880 438 1000 450C1120 462 1220 440 1330 452C1380 458 1420 454 1440 456V560H0Z" fill="#33445a" />
            <path d="M0 528C140 510 260 522 400 504C540 488 640 516 780 510C920 504 1020 490 1160 502C1280 514 1370 502 1440 506V560H0Z" fill="#131c25" />
          </svg>
          <h2 id="close-title">Build it in {p.name}.</h2>
          <p>Describe your first one. It takes a minute.</p>
          <div className="d-btns">
            <a className="d-btn big fun" href={start}>Start a {p.name} project<Arrow /></a>
            <a className="d-src" href="/">What Noveo is</a>
          </div>
        </section>
      </main>

      <footer className="d-foot">
        <span>Made by <a href="https://luigipoole.com" target="_blank" rel="noopener">Luigi Poole</a> · <a href="https://x.com/luigiplr" target="_blank" rel="noopener">@luigiplr</a> on X · open source under Apache-2.0</span>
        <nav aria-label="Legal"><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href={GITHUB} target="_blank" rel="noopener">GitHub</a></nav>
      </footer>
    </div>
  );
}
