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
            <p className="l-sub">Describe what you want, like a booking page or a habit tracker, and watch it get built right here. Your projects are saved on your computer. Only what you type goes to ChatGPT or Claude, through the account you already have.</p>
            <div className="l-btns">
              <a className="l-btn primary" href="/app">Start building<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 8h9M8.5 4l4 4-4 4" /></svg></a>
              <a className="l-btn" href="#how">How it works</a>
            </div>
            <p className="l-note">You don't need an account, and there's nothing to install.</p>
          </div>
          <div className="l-stage" data-stage aria-hidden="true"><span>boot</span><span>build</span><span>run</span></div>
        </section>

        <section id="how" className="l-s split" aria-labelledby="how-title">
          <div className="l-copy narrow">
            <h2 id="how-title" className="l-h2">Watch it write the code, and the page appear</h2>
            <p className="l-sub">You see every line the AI writes. As soon as a line is saved, that part of your app appears next to it, live.</p>
          </div>
          <div className="l-scene-box wide"><canvas className="l-scene" data-scene="bBuild" aria-hidden="true" /></div>
        </section>

        <section className="l-s lift split" aria-labelledby="tab-title">
          <div className="l-copy">
            <h2 id="tab-title" className="l-h2">What is running inside this tab</h2>
            <p className="l-sub">Building an app usually needs a computer set up just for it, often one rented in the cloud. Noveo puts that whole computer inside the page you have open.</p>
            <ul className="l-facts">
              <li><b>Linux</b><span>A real operating system, running inside the page</span></li>
              <li><b>Node, Next.js</b><span>The tools that run your app, restarting on every change</span></li>
              <li><b>The AI agent</b><span>Writes the code, runs it, and checks the result</span></li>
              <li><b>Your files</b><span>Saved in this browser, never uploaded</span></li>
            </ul>
          </div>
          <div className="l-scene-box"><canvas className="l-scene" data-scene="bStack" aria-hidden="true" /><div data-labels="bStack" aria-hidden="true" /></div>
        </section>

        <section id="models" className="l-s split flip" aria-labelledby="models-title">
          <div className="l-scene-box"><canvas className="l-scene" data-scene="bModels" aria-hidden="true" /></div>
          <div className="l-copy">
            <h2 id="models-title" className="l-h2">Use the AI you already pay for</h2>
            <p className="l-sub">Sign in with an account you have, or paste a key. Noveo sells no AI credits, and calls go from your tab straight to your provider.</p>
          </div>
        </section>

        <section id="deploy" className="l-s split deploy" aria-labelledby="deploy-title">
          <div className="l-copy">
            <h2 id="deploy-title" className="l-h2">Put it online when it's ready</h2>
            <p className="l-sub">Deploy to your own Vercel, Cloudflare or Railway account, push it to GitHub, or download a .zip. It's your code, wherever it goes.</p>
          </div>
          <ul className="l-targets" aria-label="Where it can go">
            <li><Icon svg={vercel} label="Vercel" /><span>Vercel</span></li>
            <li><Icon svg={cloudflare} label="Cloudflare" /><span>Cloudflare</span></li>
            <li><Icon svg={railway} label="Railway" /><span>Railway</span></li>
            <li><Icon svg={github} label="GitHub" /><span>GitHub</span></li>
            <li><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M4 19h16" /></svg><span>.zip</span></li>
          </ul>
        </section>

        <section id="privacy" className="l-s lift split" aria-labelledby="privacy-title">
          <div className="l-copy">
            <h2 id="privacy-title" className="l-h2">Private, and still reachable</h2>
            <p className="l-sub">Your code, chats and keys stay in your browser. Browsers only let a page talk to sites that allow it, a safety rule called CORS, and many sites don't. For those, the browser extension or the Relay app makes the request from your own computer, never through ours.</p>
          </div>
          <div className="l-scene-box">
            <canvas className="l-scene" data-scene="bWall" aria-hidden="true" />
            <span className="lab lit" style={{ left: "59%", top: "12%" }} aria-hidden="true">Extension</span>
            <span className="lab lit" style={{ left: "59%", top: "86%" }} aria-hidden="true">Relay app</span>
            <span className="lab" style={{ left: "16%", top: "70%", transform: "translate(-50%, -50%)" }} aria-hidden="true">Your session</span>
            <span className="lab" style={{ left: "84%", top: "70%", transform: "translate(-50%, -50%)" }} aria-hidden="true">The internet</span>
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
          <p className="l-sub">Your code, your chats and your keys never leave your browser.</p>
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
