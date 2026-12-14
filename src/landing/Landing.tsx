"use client";
// noveo.dev's landing page: ridges at dusk, then what Noveo is, shown by doing it. The hero is a
// shader (ridge.js); the sections below keep the landing's scenes in points (scenes.js): the tab
// taken apart, the providers round the mark, the deploy targets and the wall with the ways round
// it. Every picture is drawn by one three.js renderer, loaded after the page has painted, with
// still SVG or plain markup standing in without WebGL. The app itself is at /app.
import { useEffect, useRef, useState, type CSSProperties } from "react";
import "@fontsource/spectral/300.css";
import "@fontsource/spectral/400.css";
import nextjs from "simple-icons/icons/nextdotjs.svg?raw";
import nodejs from "simple-icons/icons/nodedotjs.svg?raw";
import tailwind from "simple-icons/icons/tailwindcss.svg?raw";
import wasm from "simple-icons/icons/webassembly.svg?raw";
import three from "simple-icons/icons/threedotjs.svg?raw";
import wordpress from "simple-icons/icons/wordpress.svg?raw";
import postgres from "simple-icons/icons/postgresql.svg?raw";
import typescript from "simple-icons/icons/typescript.svg?raw";
import vite from "simple-icons/icons/vite.svg?raw";
import astro from "simple-icons/icons/astro.svg?raw";
import svelte from "simple-icons/icons/svelte.svg?raw";
import nuxt from "simple-icons/icons/nuxt.svg?raw";
import reactrouter from "simple-icons/icons/reactrouter.svg?raw";
import html5 from "simple-icons/icons/html5.svg?raw";
import expo from "simple-icons/icons/expo.svg?raw";
import php from "simple-icons/icons/php.svg?raw";
import linux from "simple-icons/icons/linux.svg?raw";
import vercel from "simple-icons/icons/vercel.svg?raw";
import cloudflare from "simple-icons/icons/cloudflare.svg?raw";
import railway from "simple-icons/icons/railway.svg?raw";
import github from "simple-icons/icons/github.svg?raw";
import openrouter from "simple-icons/icons/openrouter.svg?raw";
import huggingface from "simple-icons/icons/huggingface.svg?raw";
import gemini from "simple-icons/icons/googlegemini.svg?raw";
import mistral from "simple-icons/icons/mistralai.svg?raw";
import deepseek from "simple-icons/icons/deepseek.svg?raw";
import { MARKS } from "@/components/factory/providerMarks";
import { FX_PATH, FxLogo } from "@/components/factory/FxLogo";
import { Mark } from "@/components/factory/Mark";
import { CSS } from "./landingCss";
import { TAB_FRAME_CSS, TabFrame } from "./TabFrame";
import { STACK_TICKER_CSS, StackTicker } from "./StackTicker";
import { MARQUEE_CSS, Marquee } from "./Marquee";
import { WorkspaceDemo } from "./WorkspaceDemo";
import { PLATFORMS } from "./platforms";

const pathOf = (svg: string) => /\sd="([^"]+)"/.exec(svg)?.[1] ?? "";
// Pollinations and EUrouter have no published icon; these are the sign-in tiles' own marks (src/ui/oauth).
const POLLINATIONS = "M12 2a4 4 0 0 1 4 4 4 4 0 0 1 4 4 4 4 0 0 1-4 4 4 4 0 0 1-8 0 4 4 0 0 1-4-4 4 4 0 0 1 4-4 4 4 0 0 1 4-4zm0 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6z";
const EUROUTER = "M3 5h7v2H5v4h4v2H5v4h5v2H3zm9 0h2v10a3 3 0 0 0 6 0V5h2v10a5 5 0 0 1-10 0z";
const ZIP = "M11 3h2v9.17l3.59-3.58L18 10l-6 6-6-6 1.41-1.41L11 12.17zM4 19h16v2H4z";
/** The marks the scenes draw in points (scenes.js). */
const LOGOS = {
  padlock: false,
  providers: [MARKS.openai, MARKS.anthropic, pathOf(openrouter), pathOf(huggingface), POLLINATIONS, EUROUTER],
  targets: [pathOf(vercel), pathOf(cloudflare), pathOf(railway), pathOf(github), ZIP],
  fx: FX_PATH, next: pathOf(nextjs), node: pathOf(nodejs), wasm: pathOf(wasm),
  // The stack's runtime layer takes each of these in turn, as STACKS lists them.
  stacks: [
    { name: "Next.js on Node", mark: pathOf(nextjs), runtime: pathOf(nodejs) },
    { name: "WordPress on PHP", mark: pathOf(wordpress), runtime: pathOf(php) },
    { name: "Vite + React on Node", mark: pathOf(vite), runtime: pathOf(nodejs) },
    { name: "Astro on Node", mark: pathOf(astro), runtime: pathOf(nodejs) },
    { name: "SvelteKit on Node", mark: pathOf(svelte), runtime: pathOf(nodejs) },
    { name: "Nuxt on Node", mark: pathOf(nuxt), runtime: pathOf(nodejs) },
    { name: "React Router on Node", mark: pathOf(reactrouter), runtime: pathOf(nodejs) },
    { name: "Expo on Node", mark: pathOf(expo), runtime: pathOf(nodejs) },
    { name: "Plain HTML", mark: pathOf(html5) },
  ],
};
const GITHUB = "https://github.com/luigiplr/noveo";
/** The nav's sections, in page order. */
const SECTIONS: Array<[string, string]> = [["how", "How it works"], ["inside", "Inside"], ["models", "Models"], ["deploy", "Deploy"], ["privacy", "Privacy"]];

function Glyph({ d, label }: { d: string; label?: string }) {
  return label
    ? <svg viewBox="0 0 24 24" fill="currentColor" role="img" aria-label={label}><path d={d} /></svg>
    : <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={d} /></svg>;
}
const ARROW = <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 8h9M8.5 4l4 4-4 4" /></svg>;
/** Start building's arrow: on hover it slides out to the right as the next one slides in. */
const Arrow = () => <span className="arr" aria-hidden="true">{ARROW}{ARROW}</span>;
const CHIP = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" /><path d="M9 2.5v3.5M15 2.5v3.5M9 18v3.5M15 18v3.5M2.5 9H6M2.5 15H6M18 9h3.5M18 15h3.5" /></svg>
);

/** Yjs has no published icon: two overlapping documents, for the shared editing it does. */
const SHARED = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="12" height="14" rx="2" /><rect x="9" y="7" width="12" height="14" rx="2" /></svg>
);

/** What it's built on, under the hero. */
const BUILT_ON: Array<[string, string, React.ReactNode]> = [
  ["fx", "https://fx.sh", <FxLogo key="fx" className="fx" />],
  ["unkernel", "https://github.com/pithings/unkernel", CHIP],
  ["Next.js", "https://nextjs.org", <Glyph key="n" d={pathOf(nextjs)} />],
  ["Node.js", "https://nodejs.org", <Glyph key="o" d={pathOf(nodejs)} />],
  ["Expo", "https://expo.dev", <Glyph key="ex" d={pathOf(expo)} />],
  ["WordPress Playground", "https://wordpress.github.io/wordpress-playground/", <Glyph key="wp" d={pathOf(wordpress)} />],
  ["PGlite", "https://pglite.dev", <Glyph key="pg" d={pathOf(postgres)} />],
  ["TypeScript 7", "https://github.com/oxc-project/tsrs", <Glyph key="ts" d={pathOf(typescript)} />],
  ["Yjs", "https://yjs.dev", SHARED],
  ["Tailwind CSS", "https://tailwindcss.com", <Glyph key="t" d={pathOf(tailwind)} />],
  ["WebAssembly", "https://webassembly.org", <Glyph key="w" d={pathOf(wasm)} />],
  ["three.js", "https://threejs.org", <Glyph key="3" d={pathOf(three)} />],
];

/** The stacks a project can be, as in New project (src/kinds.ts). */
const STACKS: Array<[string, string]> = [
  ["Next.js", pathOf(nextjs)], ["WordPress", pathOf(wordpress)], ["Vite + React", pathOf(vite)], ["Astro", pathOf(astro)],
  ["SvelteKit", pathOf(svelte)], ["Nuxt", pathOf(nuxt)], ["React Router", pathOf(reactrouter)], ["Expo", pathOf(expo)],
  ["HTML", pathOf(html5)],
];

/** Providers with a mark we can show, in one quiet row; the rest are named in the line under it. */
const PROVIDERS: Array<[string, string]> = [
  ["ChatGPT", MARKS.openai], ["Anthropic", MARKS.anthropic], ["Gemini", pathOf(gemini)], ["OpenRouter", pathOf(openrouter)],
  ["Hugging Face", pathOf(huggingface)], ["Mistral", pathOf(mistral)], ["DeepSeek", pathOf(deepseek)], ["Kimi", MARKS.kimi],
  ["AI Gateway", pathOf(vercel)],
];

/** The workspace demo in the app's window, over the hero's ridges and stars (scenes.js bRidge, bStars). */
function Workspace() {
  return (
    <div className="ws-stage">
      <canvas className="l-scene d-sky" data-scene="bRidge" aria-hidden="true" />
      <canvas className="l-scene d-sky d-stars" data-scene="bStars" aria-hidden="true" />
      <div className="win">
        <div className="win-bar">
          <i /><i /><i /><span className="mono">noveo.dev/app</span>
          <span className="win-local"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></svg>Runs in this tab</span>
        </div>
        <WorkspaceDemo />
      </div>
    </div>
  );
}

export function Landing() {
  const root = useRef<HTMLDivElement>(null);
  // The nav marks the section in view: the one crossing the upper third of the window.
  const [at, setAt] = useState<string | null>(null);
  useEffect(() => {
    const seen = new Map<string, boolean>();
    const io = new IntersectionObserver((es) => {
      for (const e of es) seen.set(e.target.id, e.isIntersecting);
      setAt(SECTIONS.map(([id]) => id).find((id) => seen.get(id)) ?? null);
    }, { rootMargin: "-35% 0px -55% 0px" });
    SECTIONS.forEach(([id]) => { const el = document.getElementById(id); if (el) io.observe(el); });
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    // The scenes load after the page has painted; three.js comes with them.
    let gone = false, scenes: { dispose(): void } | null = null;
    const start = () => void import("./scenes.js").then(({ mountScenes }) => {
      if (!gone && root.current) scenes = mountScenes(root.current, LOGOS);
    });
    const idle = (window as Window & { requestIdleCallback?: (f: () => void) => number }).requestIdleCallback;
    if (idle) idle(start); else setTimeout(start, 200);
    return () => { gone = true; scenes?.dispose(); };
  }, []);

  return (
    <div ref={root} className="landing dusk" data-tone="dark">
      <style dangerouslySetInnerHTML={{ __html: CSS + TAB_FRAME_CSS + STACK_TICKER_CSS + MARQUEE_CSS }} />
      <a className="skip" href="#main">Skip to content</a>

      <nav className="d-nav" aria-label="Main">
        <a className="d-logo" href="/" aria-label="noveo.dev home">
          <span className="d-mark" aria-hidden="true">
            <Mark className="d-mark-svg" color />
            <canvas className="l-scene" data-scene="bMark" />
          </span>
          <span aria-hidden="true">noveo<b>.</b>dev</span>
        </a>
        <div className="d-links">
          <canvas className="l-scene d-pill" data-scene="bNav" aria-hidden="true" />
          {SECTIONS.map(([id, label]) => <a key={id} href={`#${id}`} aria-current={at === id ? "true" : undefined}>{label}</a>)}
        </div>
        <div className="d-actions">
          <a className="d-gh" href={GITHUB} target="_blank" rel="noopener" aria-label="Noveo on GitHub"><Glyph d={pathOf(github)} /></a>
          <a className="d-btn fun" href="/app">Start building<Arrow /></a>
        </div>
      </nav>

      <header className="d-hero">
        <svg className="d-ridges" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
          <path d="M0 630C110 600 190 618 300 590C400 565 470 605 590 578C700 554 770 522 880 556C990 590 1080 548 1190 566C1290 582 1370 556 1440 570V900H0Z" fill="#8a96a6" />
          <path d="M0 680C90 660 170 630 280 654C390 678 450 640 560 658C680 678 760 630 870 618C980 606 1050 660 1160 644C1270 628 1350 666 1440 648V900H0Z" fill="#66788c" />
          <path d="M0 738C120 710 210 730 330 700C430 676 520 720 640 710C760 700 830 670 950 692C1070 714 1150 680 1260 698C1340 710 1400 698 1440 704V900H0Z" fill="#43576b" />
          <path d="M0 800C100 786 200 760 320 776C440 792 520 760 640 770C770 782 860 746 980 760C1100 774 1200 750 1310 764C1370 772 1410 766 1440 768V900H0Z" fill="#27384a" />
          <path d="M0 862C140 840 260 856 400 834C540 812 640 848 780 840C920 832 1020 812 1160 830C1280 846 1370 830 1440 836V900H0Z" fill="#0a0b0c" />
        </svg>
        <canvas className="l-scene d-sky" data-scene="bRidge" aria-hidden="true" />
        <canvas className="l-scene d-sky d-stars" data-scene="bStars" aria-hidden="true" />
        {/* The window round the hero: the copy and the sky, not the open source strip below. */}
        <div className="tf-area">
          <TabFrame />
          <div className="d-hero-copy">
            <h1>A private AI app builder that runs in your browser</h1>
            <p>Describe an app and an agent builds it, running live in this tab, in <StackTicker /><span className="d-sub2">No server of ours sees your code, chats or keys.</span></p>
            <a className="d-btn big fun" href="/app">Start building<Arrow /></a>
            <p className="d-note tf-note">Free · Open source · No account</p>
          </div>
        </div>
        <div className="d-built">
          <span id="built-title">Built on amazing open source projects</span>
          <Marquee label="built-title" items={BUILT_ON.map(([name, href, icon]) => ({ key: name, node: <a href={href} target="_blank" rel="noopener">{icon}<span>{name}</span></a> }))} />
        </div>
      </header>

      <main id="main">
        <section className="d-band" aria-labelledby="band-title">
          <p id="band-title"><b>No cloud machine does the work.</b> Linux, Node, PHP and your app run in the page you have open.</p>
          <div className="d-band-scene"><canvas className="l-scene" data-scene="bBand" aria-hidden="true" /></div>
          <div className="d-stacks">
            <span>Build with</span>
            <ul className="d-marks" aria-label="Stacks" data-cycle="bBand">
              {STACKS.map(([n, d]) => <li key={n} title={n}><a href={`/build/${PLATFORMS.find((p) => p.name === n)?.slug ?? ""}`} aria-label={`Build with ${n}`} style={{ display: "flex" }}><Glyph d={d} /></a></li>)}
            </ul>
          </div>
        </section>

        <section id="how" className="d-s" aria-labelledby="how-title">
          <div className="d-head">
            <h2 id="how-title">From one sentence to a running app</h2>
            <p>Say what you want. The agent writes it, runs it and checks the page. Use the chat or the fx terminal.</p>
          </div>
          <Workspace />
          <ul className="d-caps">
            <li><b>Undo anything</b><span>Every turn is a commit.</span></li>
            <li><b>Point and change</b><span>Select part of the page, say what to change.</span></li>
            <li><b>Fixes its own errors</b><span>It checks types, lint and the console.</span></li>
            <li><b>WordPress too</b><span>Plugins, themes and whole sites, in the tab.</span></li>
          </ul>
        </section>

        <section id="inside" className="d-s d-split" aria-labelledby="inside-title">
          <div className="d-copy">
            <h2 id="inside-title">What is running inside this tab</h2>
            <p>The whole computer, in this page.</p>
            <ul className="d-list">
              <li><b>Your app</b><span>The page you asked for, running</span></li>
              <li><b>The AI agent<i className="ic"><FxLogo title="fx" /></i></b><span>Writes, runs and checks the code</span></li>
              <li><b>Node and PHP<i className="ic"><Glyph d={pathOf(nodejs)} label="Node.js" /><Glyph d={pathOf(php)} label="PHP" /></i></b><span>Run your app, live on every change</span></li>
              <li><b>A database<i className="ic"><Glyph d={pathOf(postgres)} label="Postgres" /></i></b><span>Postgres, when your app needs one</span></li>
              <li><b>Linux<i className="ic"><Glyph d={pathOf(linux)} label="Linux" /></i></b><span>A real OS, in the page</span></li>
              <li><b>Your files</b><span>Kept in your browser</span></li>
            </ul>
          </div>
          <div className="d-scene tall bs"><canvas className="l-scene" data-scene="bStack" aria-hidden="true" /><div data-labels="bStack" aria-hidden="true" /></div>
        </section>

        <section id="models" className="d-s d-split" aria-labelledby="models-title">
          <div className="d-copy">
            <h2 id="models-title">Use the AI you already pay for</h2>
            <p>Sign in or paste a key. Noveo sells no credits.</p>
            <ul className="d-marks" aria-label="Providers">
              {PROVIDERS.map(([n, d]) => <li key={n} title={n}><Glyph d={d} label={n} /></li>)}
            </ul>
            <p className="d-more">Also xAI, Groq and any OpenAI-compatible server.</p>
          </div>
          <div className="d-scene"><canvas className="l-scene" data-scene="bModels" aria-hidden="true" /></div>
        </section>

        <section id="deploy" className="d-s d-split" aria-labelledby="deploy-title">
          <div className="d-copy">
            <h2 id="deploy-title">Put it online when it is ready</h2>
            <p>Deploy to your own account, push to GitHub, or download a .zip.</p>
          </div>
          <div className="d-deploy">
            <div className="d-scene short"><canvas className="l-scene" data-scene="bDeploy" aria-hidden="true" /></div>
            <ul className="d-marks" aria-label="Where it can go">
              {([["Vercel", pathOf(vercel)], ["Cloudflare", pathOf(cloudflare)], ["Railway", pathOf(railway)], ["GitHub", pathOf(github)], ["Download a .zip", ZIP]] as const).map(([n, d]) => <li key={n} title={n}><Glyph d={d} label={n} /></li>)}
            </ul>
          </div>
        </section>

        <section id="privacy" className="d-s" aria-labelledby="privacy-title">
          <div className="d-copy">
            <h2 id="privacy-title">Private, and still reachable</h2>
            <p>Code, chats and keys stay in your browser. Blocked sites go through the extension or Relay app, on your computer.</p>
          </div>
          <div className="d-scene wall">
            <canvas className="l-scene" data-scene="bWall" aria-hidden="true" />
            <span className="lab lit" style={{ left: "59%", top: "20%" }} aria-hidden="true">Extension</span>
            <span className="lab lit" style={{ left: "59%", top: "78%" }} aria-hidden="true">Relay app</span>
            <span className="lab" style={{ left: "16%", top: "68%", transform: "translate(-50%, -50%)" }} aria-hidden="true">Your session</span>
            <span className="lab" style={{ left: "84%", top: "68%", transform: "translate(-50%, -50%)" }} aria-hidden="true">The internet</span>
          </div>
        </section>

        <section className="d-close close" aria-labelledby="close-title">
          <svg viewBox="0 380 1440 180" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 440C140 410 260 430 400 404C540 380 640 420 780 410C920 400 1020 376 1160 398C1280 416 1370 398 1440 406V560H0Z" fill="#5f7389" />
            <path d="M0 486C120 470 220 448 340 462C460 476 540 448 660 458C790 470 880 438 1000 450C1120 462 1220 440 1330 452C1380 458 1420 454 1440 456V560H0Z" fill="#33445a" />
            <path d="M0 528C140 510 260 522 400 504C540 488 640 516 780 510C920 504 1020 490 1160 502C1280 514 1370 502 1440 506V560H0Z" fill="#131c25" />
          </svg>
          <canvas className="l-scene" data-scene="bClose" aria-hidden="true" />
          <h2 id="close-title"><span data-close-word="">Build in</span> <span data-close-word="lit">private.</span></h2>
          <p>Describe your first app. It takes a minute.</p>
          <div className="d-btns">
            <a className="d-btn big fun" href="/app">Start building<Arrow /></a>
            <a className="d-src" href={GITHUB} target="_blank" rel="noopener"><Glyph d={pathOf(github)} />Read the source on GitHub</a>
          </div>
        </section>
      </main>

      <footer className="d-foot">
        <span>Made by <a href="https://luigipoole.com" target="_blank" rel="noopener">Luigi Poole</a> · <a href="https://x.com/luigiplr" target="_blank" rel="noopener">@luigiplr</a> on X · open source under Apache-2.0 · Proudly built in Canada <svg className="d-leaf" viewBox="0 0 24 24" role="img" aria-label="maple leaf"><path d="M12 2 10.4 5.6 8.7 4.8l.4 4.6-2.6-2.2-.6 1.8-2.6-.4.9 2.7-1.6.8 4.3 3.5-.7 1.9 4-.7v4.6h1.6v-4.6l4 .7-.7-1.9 4.3-3.5-1.6-.8.9-2.7-2.6.4-.6-1.8-2.6 2.2.4-4.6-1.7.8Z" /></svg></span>
        <nav aria-label="Legal"><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href={GITHUB} target="_blank" rel="noopener">GitHub</a></nav>
      </footer>
    </div>
  );
}
