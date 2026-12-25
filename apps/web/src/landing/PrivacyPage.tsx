// noveo.dev/privacy: privacy shown before it's told. The hero lays what reaches us over what's on
// your screen; then the same screen side by side, as you see it and as a recording arrives (words
// masked, the chat and preview never recorded); where the line sits between your browser and
// PostHog; one session as we'd see it; the files that enforce it all, since the code is open
// source; and the policy itself. Every picture is drawn from what the code does (src/usage.ts:
// BLOCKED, the masking, scrubUrl; src/projectCount.ts; src/PostHogAnalytics.tsx; infra/posthog.tf). A server
// component in the landing's look; its one animation (a click's ripple) rests for reduced motion.
import { siGithub } from "simple-icons";
import type { ReactNode } from "react";
import { Mark } from "@/components/factory/Mark";
import { PRIVACY_DATE } from "@/legal";
import { jsonLd, pageGraph } from "@/seo";
import { AGENTS_CSS } from "./agentsCss";
import { Footer } from "./Footer";
import { CSS } from "./landingCss";
import { PLATFORM_CSS } from "./platformCss";
import { PRIVACY_CSS } from "./privacyCss";
import { PrivacyEffects } from "./PrivacyIslands";
import { PrivacyPolicy } from "./privacyPolicy";
import { Ridges } from "./Ridges";

const PRIVACY_TITLE = "Private by design, and open to check";
export const PRIVACY_LEDE = "Your projects, chats and keys stay in your browser. We count new projects, see how you use Noveo only when you say yes, and never see what you make.";

const GITHUB = "https://github.com/luigiplr/noveo";
const SRC = `${GITHUB}/blob/main`;

/** Every word turned to asterisks, spaces kept, as the recorder does it in the browser (src/usage.ts). */
const stars = (s: string) => s.replace(/\S/gu, "*");

const STAYS = ["Your code and files", "Your chats with the agent", "Your preview and terminal", "Keys, tokens and passwords", "Project names", "Your IP address"];
const REACHES = ["Which of Noveo’s buttons you click", "Errors in Noveo’s own code", "How fast pages load", "One random id"];

const SESSION: Array<[string, string, string, string?]> = [
  ["0:00", "Page view", "noveo.dev/app/:project"],
  ["0:03", "Click", "“Publish”, in the top bar"],
  ["0:05", "Opened", "“Publish your app”"],
  ["0:11", "Typed", "into a field: “**** ** * *** ****”", "masked"],
  ["0:12", "Chat", "never recorded", "blocked"],
  ["0:19", "Error", "TypeError in Noveo’s deploy code", "error"],
  ["0:20", "Page speed", "largest paint 1.4 s"],
];

const RULES: Array<[string, string]> = [
  ["Recording is off until you say yes", "The app asks once and records nothing until you accept. Settings › General changes your answer; saying no stops it and deletes the id."],
  ["One count without asking", "The first message in a new project counts as one project started, with your browser, system and time zone. Not the message, the project or an id. Decline, and later projects aren’t counted."],
  ["Masked in your browser", "Every word you see or type becomes asterisks before anything leaves, except the labels on Noveo’s own buttons and menus, so we can see which you used."],
  ["Your names stay yours", "A label holding something you named, like a project, file, site or your email, stays masked and isn’t counted."],
  ["Some places never recorded", "The preview, chat, code editor, terminal and every key or password field are blocked outright."],
  ["No profile, no cookies", "One random id in local storage links your visits. No person profile, and PostHog throws away IP addresses."],
  ["Addresses cleaned", "Page titles carry your project’s name, so they’re dropped; the project in each address becomes “:project”."],
];

const AUDIT: Array<[string, string, string]> = [
  ["What the app records, and how it’s masked", "apps/web/src/usage.ts", `${SRC}/apps/web/src/usage.ts`],
  ["The question, and the switch in Settings", "apps/web/src/components/factory/UsageConsent.tsx", `${SRC}/apps/web/src/components/factory/UsageConsent.tsx`],
  ["The count of new projects", "apps/web/src/projectCount.ts", `${SRC}/apps/web/src/projectCount.ts`],
  ["What these marketing pages count", "apps/web/src/PostHogAnalytics.tsx", `${SRC}/apps/web/src/PostHogAnalytics.tsx`],
  ["PostHog’s project settings, as code", "infra/posthog.tf", `${SRC}/infra/posthog.tf`],
];

function Glyph({ d }: { d: string }) {
  return <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={d} /></svg>;
}

/**
 * A Noveo window, drawn twice from the same parts: as you see it, and as a recording receives it.
 * `rec` masks every word and hatches over what's blocked, the way the recorder does.
 */
function Screen({ rec, click = true }: { rec?: boolean; click?: boolean }) {
  const t = (s: string) => (rec ? stars(s) : s);
  return (
    <div className={rec ? "pv-win rec" : "pv-win"} aria-hidden="true">
      <div className="pv-win-bar">
        <span className="pv-win-dots"><i /><i /><i /></span>
        <span className="pv-win-mark"><Mark className="d-mark-svg" color /></span>
        <span className="pv-t">{t("Tax helper")}</span>
        <span className="pv-win-acts">
          <span className="pv-chip">Feedback</span>
          <span className="pv-chip solid">Publish{click && <span className="pv-ripple" />}</span>
        </span>
      </div>
      <div className="pv-win-body">
        <div className="pv-pane chat">
          {rec ? (
            <span className="pv-blocked"><b>Chat</b>never recorded</span>
          ) : (
            <>
              <p className="pv-msg you">Build me a tax tool for my freelance invoices</p>
              <p className="pv-msg">Done. It totals each quarter and sets aside 25% for tax.</p>
              <p className="pv-input">Add a CSV export…</p>
            </>
          )}
        </div>
        <div className="pv-pane preview">
          {rec ? (
            <span className="pv-blocked"><b>Preview</b>never recorded</span>
          ) : (
            <div className="pv-app">
              <b>Q3 invoices</b>
              <span><i>Acme Studio</i><em>$4,200</em></span>
              <span><i>Northwind</i><em>$2,850</em></span>
              <span className="sum"><i>Set aside</i><em>$1,762</em></span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function PolicySection({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="pv-sec">
      <h3><span>{String(n).padStart(2, "0")}</span>{title}</h3>
      <div className="pv-body">{children}</div>
    </section>
  );
}

const Lede = ({ children }: { children: ReactNode }) => <p className="pv-lede">{children}</p>;

export function PrivacyPage() {
  return (
    <div className="landing dusk" data-tone="dark">
      <PrivacyEffects />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(pageGraph({ path: "/privacy", name: PRIVACY_TITLE, description: PRIVACY_LEDE, crumbs: [["/privacy", "Privacy"]] })) }} />
      <style dangerouslySetInnerHTML={{ __html: CSS + PLATFORM_CSS + AGENTS_CSS + PRIVACY_CSS }} />
      <a className="skip" href="#main">Skip to content</a>

      <nav className="d-nav p-nav pv-nav" aria-label="Main">
        <a className="d-logo" href="/" aria-label="noveo.dev home">
          <span className="d-mark" aria-hidden="true"><Mark className="d-mark-svg" color /></span>
          <span aria-hidden="true">noveo<b>.</b>dev</span>
        </a>
        <div className="d-links">
          <a href="#recording">A recording</a>
          <a href="#in-the-app">The rules</a>
          <a href="#check">Check the code</a>
          <a href="#policy">The policy</a>
        </div>
        <div className="d-actions">
          <a className="d-gh" href={GITHUB} target="_blank" rel="noopener" aria-label="Noveo on GitHub"><Glyph d={siGithub.path} /></a>
          <a className="d-btn" href="/app">Open the app</a>
        </div>
      </nav>

      <header className="d-hero p-hero pv-hero">
        <Ridges />
        <div className="p-grid">
          <div className="p-copy">
            <h1 className="a-enter">{PRIVACY_TITLE}</h1>
            <p className="a-enter">{PRIVACY_LEDE}</p>
            <div className="pv-btns a-enter">
              <a className="d-btn big" href="#recording">See what we see</a>
              <a className="d-src" href="#check">Check the code</a>
            </div>
          </div>
          <div className="pv-vis a-enter" data-lean="" role="img" aria-label="Your Noveo window, and beside it what a recording of it receives: the window's frame, its words as rows of dots and your click, with the chat and the preview stopped at the mask in your browser and never recorded.">
            {/* Without WebGL, or until the points are on, the same idea as two cards (privacyScenes.js draws it in 3D). */}
            <figure className="pv-stack" aria-hidden="true">
              <div className="back"><Screen click={false} /><figcaption>Your screen</figcaption></div>
              <div className="front"><Screen rec /><figcaption>What reaches us, if you say yes</figcaption></div>
            </figure>
            <canvas className="l-scene" data-scene="vMask" aria-hidden="true" />
            <div className="a-labs pv-labs" data-labels="vMask" aria-hidden="true" />
          </div>
        </div>
      </header>

      <main id="main">
        <section id="recording" className="d-s" aria-labelledby="rec-title">
          <div className="d-head">
            <h2 id="rec-title">What a recording really looks like</h2>
            <p>The same moment twice. Masking happens in your browser, so the words on the left never leave it.</p>
          </div>
          <div className="pv-compare">
            <figure>
              <figcaption><span className="pv-dot you" />On your screen</figcaption>
              <Screen click={false} />
            </figure>
            <div className="pv-arrow" aria-hidden="true">
              <svg viewBox="0 0 48 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M2 8h42M37 2l7 6-7 6" /></svg>
              <span>masked in your browser</span>
            </div>
            <figure>
              <figcaption><span className="pv-dot rec" />What PostHog receives</figcaption>
              <Screen rec />
            </figure>
          </div>
          <ul className="pv-legend">
            <li><span className="k mask">****</span>Your words and inputs: masked</li>
            <li><span className="k label">Publish</span>Noveo’s own button labels: kept</li>
            <li><span className="k hatch" />Chat, preview, editor, terminal, secrets: never recorded</li>
            <li><span className="k click" />Where you clicked: recorded</li>
          </ul>
        </section>

        <section className="d-s" aria-labelledby="line-title">
          <div className="d-head">
            <h2 id="line-title">Where the line is</h2>
            <p>Most of Noveo never leaves your browser at all. A short list crosses after you say yes. Before that, we count only that a new project was started.</p>
          </div>
          <div className="pv-line">
            <div className="pv-zone you">
              <h3>Stays in your browser</h3>
              <ul>{STAYS.map((s) => <li key={s}>{s}</li>)}</ul>
            </div>
            <div className="pv-gate" aria-hidden="true">
              <span className="pv-gate-rule" />
              <span className="pv-gate-badge">Masked here<small>only after a yes</small></span>
              <span className="pv-gate-rule" />
            </div>
            <div className="pv-zone ph">
              <h3>Reaches PostHog</h3>
              <ul>{REACHES.map((s) => <li key={s}>{s}</li>)}</ul>
            </div>
          </div>
        </section>

        <section id="in-the-app" className="d-s" aria-labelledby="session-title">
          <div className="d-head">
            <h2 id="session-title">One session, as we see it</h2>
            <p>Enough to find what broke and fix it. Not enough to know who you are or what you’re making.</p>
          </div>
          <div className="pv-session">
            <ol className="pv-log" aria-label="An example session as PostHog receives it">
              {SESSION.map(([at, what, detail, tone]) => (
                <li key={at + what} className={tone}>
                  <time>{at}</time><b>{what}</b><span>{detail}</span>
                </li>
              ))}
            </ol>
            <ul className="pv-rules">
              {RULES.map(([b, s]) => <li key={b}><b>{b}</b><span>{s}</span></li>)}
            </ul>
          </div>
        </section>

        <section className="d-s pv-pair" aria-label="These pages, and feedback">
          <div>
            <h3>On these pages</h3>
            <p>The pages you’re reading count visits and two clicks, Start building and GitHub. No cookies, nothing kept in your browser, no recordings, and nothing to accept.</p>
          </div>
          <div>
            <h3>When you send feedback</h3>
            <p>The Feedback button opens a chat that reaches us through PostHog, and a person reads every message. If you’ve said yes to recording, it comes with the session it was sent from, so we can see what went wrong.</p>
          </div>
        </section>

        <section id="check" className="d-s" aria-labelledby="check-title">
          <div className="d-head">
            <h2 id="check-title">Don’t take our word for it</h2>
            <p>Noveo is open source under Apache-2.0. These files decide what leaves your browser. Read them, or run your own copy.</p>
          </div>
          <ul className="pv-audit">
            {AUDIT.map(([what, path, href]) => (
              <li key={path}>
                <a href={href} target="_blank" rel="noopener">
                  <Glyph d={siGithub.path} />
                  <span>{what}</span>
                  <code>{path}</code>
                </a>
              </li>
            ))}
          </ul>
        </section>

        <section className="d-close close p-close pv-close" aria-labelledby="close-title">
          <svg viewBox="0 380 1440 180" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 440C140 410 260 430 400 404C540 380 640 420 780 410C920 400 1020 376 1160 398C1280 416 1370 398 1440 406V560H0Z" fill="#5f7389" />
            <path d="M0 486C120 470 220 448 340 462C460 476 540 448 660 458C790 470 880 438 1000 450C1120 462 1220 440 1330 452C1380 458 1420 454 1440 456V560H0Z" fill="#33445a" />
            <path d="M0 528C140 510 260 522 400 504C540 488 640 516 780 510C920 504 1020 490 1160 502C1280 514 1370 502 1440 506V560H0Z" fill="#131c25" />
          </svg>
          <h2 id="close-title">Build in private</h2>
          <p>Free, open source, no sign-up. Your work stays in your browser.</p>
          <div className="d-btns">
            <a className="d-btn big" href="/app">Open the app</a>
            <a className="d-src" href="#policy">Read the full policy</a>
          </div>
        </section>

        <section id="policy" className="d-s pv-policy" aria-labelledby="policy-title">
          <div className="d-head">
            <h2 id="policy-title">Privacy Policy</h2>
            <p>Updated {PRIVACY_DATE}. The full text, which is what applies. <a href="/terms">Terms of Use</a></p>
          </div>
          <div className="pv-text">
            <PrivacyPolicy Section={PolicySection} Lede={Lede} />
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
