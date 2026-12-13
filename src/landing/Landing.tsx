"use client";
// noveo.dev's landing page: what Noveo is, shown by doing it. Each section is one of Noveo's
// own scenes in points (scenes.js): Linux booting into an app, an editor and its page, the
// browser tab taken apart, the providers round the mark, the wall and the ways round it. Dark
// by default, with a switch for light (kept in this browser). The app itself is at /app.
import { useEffect, useRef, useState } from "react";
import nextjs from "simple-icons/icons/nextdotjs.svg?raw";
import nodejs from "simple-icons/icons/nodedotjs.svg?raw";
import tailwind from "simple-icons/icons/tailwindcss.svg?raw";
import wasm from "simple-icons/icons/webassembly.svg?raw";
import three from "simple-icons/icons/threedotjs.svg?raw";
import vercel from "simple-icons/icons/vercel.svg?raw";
import cloudflare from "simple-icons/icons/cloudflare.svg?raw";
import railway from "simple-icons/icons/railway.svg?raw";
import github from "simple-icons/icons/github.svg?raw";
import openrouter from "simple-icons/icons/openrouter.svg?raw";
import huggingface from "simple-icons/icons/huggingface.svg?raw";
import { MARKS } from "@/components/factory/providerMarks";
import { FX_PATH, FxLogo } from "@/components/factory/FxLogo";
import { CSS } from "./landingCss";

const pathOf = (svg: string) => /\sd="([^"]+)"/.exec(svg)?.[1] ?? "";
/** The marks the scenes draw in points (scenes.js). */
const LOGOS = {
  // The sign-in tiles' marks, in their order (src/ui/oauth): ChatGPT, Anthropic, OpenRouter, Hugging Face, Pollinations, EUrouter.
  providers: [
    MARKS.openai, MARKS.anthropic, pathOf(openrouter), pathOf(huggingface),
    "M12 2a4 4 0 0 1 4 4 4 4 0 0 1 4 4 4 4 0 0 1-4 4 4 4 0 0 1-8 0 4 4 0 0 1-4-4 4 4 0 0 1 4-4 4 4 0 0 1 4-4zm0 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
    "M3 5h7v2H5v4h4v2H5v4h5v2H3zm9 0h2v10a3 3 0 0 0 6 0V5h2v10a5 5 0 0 1-10 0z",
  ],
  // The layers of the tab in 3D: fx (FxLogo's path, in its own viewBox), Next.js, Node.js, WebAssembly.
  // Where the deploy scene sends the app, in the order of the list under it.
  targets: [pathOf(vercel), pathOf(cloudflare), pathOf(railway), pathOf(github), "M11 3h2v9.17l3.59-3.58L18 10l-6 6-6-6 1.41-1.41L11 12.17zM4 19h16v2H4z"],
  fx: FX_PATH, next: pathOf(nextjs), node: pathOf(nodejs), wasm: pathOf(wasm),
};
const GITHUB = "https://github.com/luigiplr/noveo";
const TONE_KEY = "noveo.landing.tone";
type Tone = "dark" | "light";

function Mark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path d="M14 52V30a14 14 0 0 1 28 0v22" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
      <circle cx="52" cy="16" r="5" fill="var(--l-accent)" />
    </svg>
  );
}

function Icon({ svg, label }: { svg: string; label: string }) {
  return <svg viewBox="0 0 24 24" fill="currentColor" role="img" aria-label={label}><path d={pathOf(svg)} /></svg>;
}

/** The nav's sections, in page order. */
const SECTIONS: Array<[string, string]> = [["how", "How it works"], ["models", "Models"], ["deploy", "Deploy"], ["privacy", "Privacy"]];

export function Landing() {
  const root = useRef<HTMLDivElement>(null);
  const scenes = useRef<{ retone(): void; dispose(): void } | null>(null);
  const [tone, setTone] = useState<Tone>("dark");

  useEffect(() => {
    try { if (localStorage.getItem(TONE_KEY) === "light") setTone("light"); } catch {}
  }, []);
  useEffect(() => {
    // The scenes load after the page has painted; three.js comes with them.
    let gone = false;
    const start = () => void import("./scenes.js").then(({ mountScenes }) => {
      if (!gone && root.current) scenes.current = mountScenes(root.current, LOGOS);
    });
    const idle = (window as Window & { requestIdleCallback?: (f: () => void) => number }).requestIdleCallback;
    if (idle) idle(start); else setTimeout(start, 200);
    return () => { gone = true; scenes.current?.dispose(); scenes.current = null; };
  }, []);
  useEffect(() => { scenes.current?.retone(); }, [tone]);
  // The nav marks the section in view: the last one whose top has passed the upper third.
  const [at, setAt] = useState<string | null>(null);
  useEffect(() => {
    const ids = SECTIONS.map(([id]) => id);
    const els = ids.map((id) => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
    const seen = new Map<string, boolean>();
    const io = new IntersectionObserver((es) => {
      for (const e of es) seen.set(e.target.id, e.isIntersecting);
      setAt(ids.find((id) => seen.get(id)) ?? null);
    }, { rootMargin: "-35% 0px -55% 0px" });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, []);

  const flip = () => {
    const next: Tone = tone === "dark" ? "light" : "dark";
    setTone(next);
    try { localStorage.setItem(TONE_KEY, next); } catch {}
  };

  return (
    <div ref={root} className="landing" data-tone={tone}>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <a className="skip" href="#main">Skip to content</a>

      <header className="l-nav">
        <a className="l-logo" href="/" aria-label="noveo.dev home"><Mark className="l-mark" /><span>noveo<b>.</b>dev</span></a>
        <nav aria-label="Sections">
          {SECTIONS.map(([id, label]) => <a key={id} href={`#${id}`} aria-current={at === id ? "true" : undefined}>{label}</a>)}
          <span className="sep" aria-hidden="true" />
          <a href={GITHUB} target="_blank" rel="noopener" className="ext">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={pathOf(github)} /></svg>GitHub
          </a>
        </nav>
        <div className="l-actions">
        <button type="button" className="l-tone" onClick={flip} aria-label={tone === "dark" ? "Switch to light" : "Switch to dark"}>
          {tone === "dark" ? (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
          ) : (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" /></svg>
          )}
        </button>
        <a className="l-btn primary small" href="/app">Start building</a>
        </div>
      </header>

      <main id="main">
        <section className="l-s lift hero" aria-labelledby="hero-title">
          <canvas className="l-scene" data-scene="bBoot" aria-hidden="true" />
          <div className="l-copy">
            <p className="l-eyebrow"><span aria-hidden="true" />Free and open source</p>
            <h1 id="hero-title" className="l-h1">Make apps with AI, privately, in your browser.</h1>
            <p className="l-sub">Describe an app and watch it get built, right here. Your projects stay on your computer.</p>
            <div className="l-btns">
              <a className="l-btn primary" href="/app">Start building<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 8h9M8.5 4l4 4-4 4" /></svg></a>
              <a className="l-btn" href="#how">How it works</a>
            </div>
            <p className="l-note">No sign-up, nothing to install.</p>
          </div>
          <div className="l-stage" data-stage aria-hidden="true"><span>boot</span><span>build</span><span>run</span></div>
          <a className="l-scroll" href="#how" aria-label="Scroll to how it works">
            <span>Scroll</span>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m4.5 6.5 3.5 3.5 3.5-3.5" /></svg>
          </a>
        </section>

        <section id="how" className="l-s split" aria-labelledby="how-title">
          <div className="l-copy narrow">
            <h2 id="how-title" className="l-h2">Watch it write the code, and the page appear</h2>
            <p className="l-sub">Every line it writes shows up in your app, live.</p>
          </div>
          <div className="l-scene-box wide"><canvas className="l-scene" data-scene="bBuild" aria-hidden="true" /></div>
        </section>

        <section className="l-s lift split" aria-labelledby="tab-title">
          <div className="l-copy">
            <h2 id="tab-title" className="l-h2">What is running inside this tab</h2>
            <p className="l-sub">No cloud machine. The whole computer runs in this page.</p>
            <ul className="l-facts">
              <li><b>Linux</b><span>A real OS, in the page</span></li>
              <li><b>Node, Next.js</b><span>Run your app, live on every change</span></li>
              <li><b>The AI agent</b><span>Writes, runs and checks the code</span></li>
              <li><b>Your files</b><span>Kept in your browser</span></li>
            </ul>
          </div>
          <div className="l-scene-box"><canvas className="l-scene" data-scene="bStack" aria-hidden="true" /><div data-labels="bStack" aria-hidden="true" /></div>
        </section>

        <section id="models" className="l-s split flip" aria-labelledby="models-title">
          <div className="l-scene-box"><canvas className="l-scene" data-scene="bModels" aria-hidden="true" /></div>
          <div className="l-copy">
            <h2 id="models-title" className="l-h2">Use the AI you already pay for</h2>
            <p className="l-sub">Sign in or paste a key. Calls go straight to your provider.</p>
          </div>
        </section>

        <section id="deploy" className="l-s split deploy" aria-labelledby="deploy-title">
          <div className="l-copy">
            <h2 id="deploy-title" className="l-h2">Put it online when it's ready</h2>
            <p className="l-sub">Deploy to your own account, push to GitHub, or take a .zip.</p>
          </div>
          <div className="l-deploy-side">
          <div className="l-scene-box short"><canvas className="l-scene" data-scene="bDeploy" aria-hidden="true" /></div>
          <ul className="l-targets" aria-label="Where it can go" data-cycle="bDeploy">
            <li><Icon svg={vercel} label="Vercel" /><span>Vercel</span></li>
            <li style={{ "--brand": "#f38020" } as React.CSSProperties}><Icon svg={cloudflare} label="Cloudflare" /><span>Cloudflare</span></li>
            <li><Icon svg={railway} label="Railway" /><span>Railway</span></li>
            <li><Icon svg={github} label="GitHub" /><span>GitHub</span></li>
            <li><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M4 19h16" /></svg><span>.zip</span></li>
          </ul>
          </div>
        </section>

        <section id="privacy" className="l-s lift split" aria-labelledby="privacy-title">
          <div className="l-copy">
            <h2 id="privacy-title" className="l-h2">Private, and still reachable</h2>
            <p className="l-sub">Code, chats and keys stay in your browser. Sites that block browsers go through the extension or Relay app, on your own computer.</p>
          </div>
          <div className="l-scene-box mid">
            <canvas className="l-scene" data-scene="bWall" aria-hidden="true" />
            <span className="lab lit" style={{ left: "59%", top: "20%" }} aria-hidden="true">Extension</span>
            <span className="lab lit" style={{ left: "59%", top: "78%" }} aria-hidden="true">Relay app</span>
            <span className="lab" style={{ left: "16%", top: "68%", transform: "translate(-50%, -50%)" }} aria-hidden="true">Your session</span>
            <span className="lab" style={{ left: "84%", top: "68%", transform: "translate(-50%, -50%)" }} aria-hidden="true">The internet</span>
          </div>
        </section>

        <section className="l-rail" aria-labelledby="rail-title">
          <h2 id="rail-title" className="l-h3">Powered by open source</h2>
          <ul>
            <li><a href="https://fx.sh" target="_blank" rel="noopener"><FxLogo className="h-5 w-auto" /><span>fx</span></a></li>
            <li><a href="https://github.com/pithings/unkernel" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" /><path d="M9 2.5v3.5M15 2.5v3.5M9 18v3.5M15 18v3.5M2.5 9H6M2.5 15H6M18 9h3.5M18 15h3.5" /></svg><span>unkernel</span></a></li>
            <li><a href="https://nextjs.org" target="_blank" rel="noopener"><Icon svg={nextjs} label="Next.js" /><span>Next.js</span></a></li>
            <li><a href="https://nodejs.org" target="_blank" rel="noopener"><Icon svg={nodejs} label="Node.js" /><span>Node.js</span></a></li>
            <li><a href="https://tailwindcss.com" target="_blank" rel="noopener"><Icon svg={tailwind} label="Tailwind CSS" /><span>Tailwind CSS</span></a></li>
            <li><a href="https://webassembly.org" target="_blank" rel="noopener"><Icon svg={wasm} label="WebAssembly" /><span>WebAssembly</span></a></li>
            <li><a href="https://threejs.org" target="_blank" rel="noopener"><Icon svg={three} label="three.js" /><span>three.js</span></a></li>
          </ul>
        </section>

        <section className="l-close" aria-labelledby="close-title">
          <canvas className="l-scene" data-scene="bClose" aria-hidden="true" />
          <h2 id="close-title" className="l-giant"><span data-close-word="">Build in</span> <em data-close-word="lit">private.</em></h2>
          <p className="l-sub">Nothing leaves your browser.</p>
          <div className="l-btns"><a className="l-btn primary" href="/app">Start building</a><a className="l-btn" href={GITHUB} target="_blank" rel="noopener">Star it on GitHub</a></div>
        </section>
      </main>

      <footer className="l-foot">
        <span>Made by <a className="l-credit" href="https://luigipoole.com" target="_blank" rel="noopener">Luigi Poole</a> · <a className="l-credit" href="https://x.com/luigiplr" target="_blank" rel="noopener">@luigiplr</a> on X · open source under Apache-2.0</span>
        <nav aria-label="Legal"><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href={GITHUB} target="_blank" rel="noopener">GitHub</a></nav>
      </footer>
    </div>
  );
}
