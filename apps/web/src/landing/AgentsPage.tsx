// noveo.dev/agents: how to let an agent on your computer (ChatGPT and Codex, Claude Code, Cursor)
// build in Noveo, in a tab in your own browser, through Noveo Relay's MCP endpoint
// (apps/relay/src-tauri/src/mcp.rs). In the homepage's look: the hero's ridges at dusk, with the
// path a request takes beside the copy, then the four setup steps, what the tools do (the same
// set src/outsideAgents/protocol.ts lists), what stays with the person, and ChatGPT's own browser
// (WebMCP, src/webMcp) for those who'd rather install nothing. Everything said is what the code
// does. A server component: only its scenes (AgentsIslands.tsx, agentsScenes.js) ship JavaScript:
// the path a request takes and two browsers in a session, in 3D points. Without WebGL the hero
// shows the same path as plain HTML, and the session two windows drawn in CSS.
import ArrowDownToLine from "lucide-react/icons/arrow-down-to-line";
import { siApple, siClaude, siCursor, siGithub, siLinux } from "simple-icons";
import { Mark } from "@/components/factory/Mark";
import { MARKS } from "@/components/factory/providerMarks";
import { AGENT_TOOLS, MCP_PORT } from "@/outsideAgents/protocol";
import { RELAY_DOWNLOADS } from "@/relayDownloads";
import { jsonLd, pageGraph } from "@/seo";
import { AGENTS_CSS } from "./agentsCss";
import { Footer } from "./Footer";
import { CSS } from "./landingCss";
import { PLATFORM_CSS } from "./platformCss";
import { AgentsEffects } from "./AgentsIslands";
import { Ridges } from "./Ridges";

const GITHUB = "https://github.com/luigiplr/noveo";
const SETUP = "/app?settings=agents";
export const AGENTS_TITLE = "Let ChatGPT, Codex or Claude Code build in Noveo";
export const AGENTS_LEDE = "Your agent asks, and Noveo builds the app in a tab in your own browser, where you can watch it, stop it or take over.";

function Glyph({ d, className }: { d: string; className?: string }) {
  return <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}><path d={d} /></svg>;
}
const ARROW = <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 8h9M8.5 4l4 4-4 4" /></svg>;
const Arrow = () => <span className="arr" aria-hidden="true">{ARROW}{ARROW}</span>;

/** The agents Settings writes a ready line for, with their own marks. */
const AGENTS: Array<{ name: string; d: string }> = [
  { name: "ChatGPT", d: MARKS.openai },
  { name: "Codex", d: MARKS.openai },
  { name: "Claude Code", d: siClaude.path },
  { name: "Cursor", d: siCursor.path },
];

/** The tools, grouped as the person would say them; the names are what an agent sees. */
const TOOLS: Array<[string, string, string]> = [
  ["Projects", "List them, open one, start a new one on any stack, rename or delete.", "list_projects open_project rename_project delete_project"],
  ["Building", "Hand Noveo's agent a prompt and get back its summary, the files it changed and the preview.", "build"],
  ["The chat", "Read the conversation, answer the agent's questions, stop a turn or start fresh.", "read_chat answer_question stop new_chat"],
  ["Files and terminal", "Read and write files, and run commands in the Linux in your tab.", "list_files read_file write_file run_command"],
  ["Preview", "Get its address, check a page for errors, or restart the dev server.", "get_preview_url check_preview restart_preview"],
  ["Versions", "See every saved version, save one, or go back to one.", "list_versions save_version restore_version"],
  ["Models and publishing", "Pick the model Noveo's agent uses, and publish once you approve it.", "list_models set_model publish"],
  ["Working together", "Share the project and get its invite link, join someone's session, see who's here.", "share_project join_session get_session leave_session"],
];

const FACTS: Array<[string, string]> = [
  ["Only this computer", `The Relay listens on 127.0.0.1:${MCP_PORT}. Web pages and other machines can't reach it.`],
  ["A token per agent", "Made after you allow it in the Relay, and revoked in Settings whenever you like."],
  ["You see every request", "It shows in the chat with the agent's name, and Stop ends it."],
  ["Publishing waits for you", "Nothing goes live until you approve it in the tab."],
  ["Keys stay where they are", "No tool reads or changes your API keys or sign-ins."],
];

export function AgentsPage() {
  return (
    <div className="landing dusk" data-tone="dark">
      <AgentsEffects opts={{ marks: [MARKS.openai, siClaude.path, siCursor.path] }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(pageGraph({ path: "/agents", name: AGENTS_TITLE, description: AGENTS_LEDE, crumbs: [["/agents", "Agents"]] })) }} />
      <style dangerouslySetInnerHTML={{ __html: CSS + PLATFORM_CSS + AGENTS_CSS }} />
      <a className="skip" href="#main">Skip to content</a>

      <nav className="d-nav p-nav" aria-label="Main">
        <a className="d-logo" href="/" aria-label="noveo.dev home">
          <span className="d-mark" aria-hidden="true"><Mark className="d-mark-svg" color /></span>
          <span aria-hidden="true">noveo<b>.</b>dev</span>
        </a>
        <div className="d-links">
          <a href="#setup">Set it up</a>
          <a href="#tools">What it can do</a>
          <a href="#together">Together</a>
          <a href="#safe">What stays yours</a>
        </div>
        <div className="d-actions">
          <a className="d-gh" href={GITHUB} target="_blank" rel="noopener" aria-label="Noveo on GitHub"><Glyph d={siGithub.path} /></a>
          <a className="d-btn fun" href={SETUP}>Set up an agent<Arrow /></a>
        </div>
      </nav>

      <header className="d-hero p-hero">
        <Ridges />
        <canvas className="l-scene d-sky" data-scene="bRidge" aria-hidden="true" />
        <canvas className="l-scene d-sky d-stars" data-scene="bStars" aria-hidden="true" />
        <div className="p-grid">
          <div className="p-copy">
            <h1 className="a-enter">{AGENTS_TITLE}</h1>
            <p className="a-enter">{AGENTS_LEDE}</p>
            <a className="d-btn big fun" href={SETUP}>Set up an agent<Arrow /></a>
            <p className="d-note">Free and open source. No sign-up. Four steps, once.</p>
          </div>
          <div className="a-vis a-enter" data-lean="" role="img" aria-label={`Your agent sends a request to Noveo Relay on 127.0.0.1:${MCP_PORT}, which hands it to the Noveo tab in your browser; the answer comes back the same way.`}>
            <div className="a-flow" aria-hidden="true">
              <div className="a-node a-agents">
                <span className="a-lab">Your agent</span>
                <ul className="a-chips">
                  {AGENTS.map((a) => <li key={a.name}><Glyph d={a.d} />{a.name}</li>)}
                </ul>
              </div>
              <div className="a-wire" />
              <div className="a-node a-relay">
                <span className="a-ico"><Mark className="d-mark-svg" color /></span>
                <span><b>Noveo Relay</b><code>127.0.0.1:{MCP_PORT}/mcp</code></span>
                <span className="a-lock">This computer only</span>
              </div>
              <div className="a-wire" />
              <div className="a-node a-tab">
                <div className="a-bar"><i /><i /><i /><span>noveo.dev/app</span></div>
                <div className="a-body">
                  <div className="a-chat">
                    <p className="a-you">Codex: a booking page for my studio</p>
                    <p>Made the page and the form. Checking it now.</p>
                    <small>Codex is building in this tab</small>
                  </div>
                  <div className="a-prev"><b>Book a class</b><i /><i /><i /><em>Pick a time</em></div>
                </div>
              </div>
            </div>
            <canvas className="l-scene" data-scene="aRoute" aria-hidden="true" />
            <div className="a-labs" data-labels="aRoute" aria-hidden="true" />
          </div>
        </div>
      </header>

      <main id="main">
        <section id="setup" className="d-s" aria-labelledby="setup-title">
          <div className="d-head">
            <h2 id="setup-title">Set it up once</h2>
            <p>Four steps on this computer. After that, ask your agent for an app and keep the Noveo tab open while it works.</p>
          </div>
          <ol className="a-steps">
            <li>
              <b>Install Noveo Relay</b>
              <p>A small menu bar app that answers only this computer.</p>
              <div className="a-do">
                <a className="a-pill" href={RELAY_DOWNLOADS.mac} download><Glyph d={siApple.path} />macOS</a>
                <a className="a-pill" href={RELAY_DOWNLOADS.windows} download><ArrowDownToLine aria-hidden="true" />Windows</a>
                <a className="a-pill" href={RELAY_DOWNLOADS.linux} download><Glyph d={siLinux.path} />Linux</a>
              </div>
            </li>
            <li>
              <b>Open Agents in Settings</b>
              <p>In Noveo, in the browser you use every day. Connect the Relay there if it asks.</p>
              <div className="a-do"><a className="a-pill" href={SETUP}>Open Settings{ARROW}</a></div>
            </li>
            <li>
              <b>Turn agents on and make a token</b>
              <p>The Relay asks you to allow each one. Name it after the agent.</p>
              <div className="a-mock" aria-hidden="true">Allow agents on this computer<span className="a-sw" /></div>
            </li>
            <li>
              <b>Paste it into your agent</b>
              <p>Settings shows the line for your agent with the token in it. Copy it once.</p>
              <div className="a-mock" aria-hidden="true"><code>[mcp_servers.noveo]</code></div>
            </li>
          </ol>
          <div className="a-snips" aria-label="What Settings gives you to paste, with your token in place of the highlighted part">
            <div className="a-snip">
              <span><Glyph d={MARKS.openai} />ChatGPT and Codex · ~/.codex/config.toml</span>
              <pre>{"[mcp_servers.noveo]\nurl = \"http://127.0.0.1:" + MCP_PORT + "/mcp\"\nhttp_headers = { \"Authorization\" = \"Bearer "}<em>your-token</em>{"\" }"}</pre>
            </div>
            <div className="a-snip">
              <span><Glyph d={siClaude.path} />Claude Code · in a terminal</span>
              <pre>{"claude mcp add --transport http noveo http://127.0.0.1:" + MCP_PORT + "/mcp --header \"Authorization: Bearer "}<em>your-token</em>{"\""}</pre>
            </div>
            <div className="a-snip">
              <span><Glyph d={siCursor.path} />Cursor · mcp.json</span>
              <pre>{"{ \"mcpServers\": { \"noveo\": {\n  \"url\": \"http://127.0.0.1:" + MCP_PORT + "/mcp\",\n  \"headers\": { \"Authorization\": \"Bearer "}<em>your-token</em>{"\" } } } }"}</pre>
            </div>
          </div>
        </section>

        <section id="tools" className="d-s" aria-labelledby="tools-title">
          <div className="d-head">
            <h2 id="tools-title">What your agent can do</h2>
            <p>What you can do in the tab, as {AGENT_TOOLS.length} tools. The work runs in your browser tab, and your agent gets the results.</p>
          </div>
          <ul className="a-tools">
            {TOOLS.map(([b, s, names]) => <li key={b}><b>{b}</b><span>{s}</span><code>{names}</code></li>)}
          </ul>
        </section>

        <section id="together" className="d-s d-split" aria-labelledby="together-title">
          <div className="d-copy">
            <h2 id="together-title">Build together, agents included</h2>
            <p>Your agent shares the project and hands you a link. Whoever opens it edits with you live in their own browser, and their agent can join with the same link. Requests wait their turn, so two agents never build over each other.</p>
            <ul className="d-list">
              <li><b>share_project</b><span>Starts the session, returns the link</span></li>
              <li><b>join_session</b><span>Joins from a link or code</span></li>
              <li><b>build</b><span>Waits its turn in the queue</span></li>
            </ul>
          </div>
          <div className="a-duo" data-lean="" role="img" aria-label="Your agent shares the project and gets an invite link; a friend's agent joins with that link and asks for a change, which waits its turn.">
            <div className="a-tog"><canvas className="l-scene" data-scene="aTogether" aria-hidden="true" /></div>
            <div className="a-term">
              <span className="a-lab"><Glyph d={MARKS.openai} />Codex · your computer</span>
              <p className="a-ask">Share this project so Ana can help</p>
              <p className="a-call">share_project</p>
              <p>Sharing &ldquo;Studio bookings&rdquo;. Invite link: <em>noveo.dev/join#maple-412-river-light</em></p>
            </div>
            <div className="a-term">
              <span className="a-lab"><Glyph d={siClaude.path} className="a-claude" />Claude Code · Ana&apos;s computer</span>
              <p className="a-ask">Join maple-412-river-light, then add a pricing page</p>
              <p className="a-call">join_session · build</p>
              <p>Joined, with Sam here. Waiting in the queue, 1 ahead.</p>
            </div>
          </div>
        </section>

        <section id="safe" className="d-s" aria-labelledby="safe-title">
          <div className="d-head">
            <h2 id="safe-title">What stays yours</h2>
            <p>Agents are off until you turn them on, and you can turn them off again in Settings.</p>
          </div>
          <ul className="a-facts">
            {FACTS.map(([b, s]) => <li key={b}><b>{b}</b><span>{s}</span></li>)}
          </ul>
          <div className="a-alt">
            <div>
              <h3>Rather not install anything?</h3>
              <p>Open noveo.dev/app in the ChatGPT desktop app&apos;s own browser and its agent gets the same tools there. Projects you make in it stay in that browser, apart from the ones in your usual one.</p>
            </div>
            <a className="a-pill" href="/app">Open Noveo{ARROW}</a>
          </div>
        </section>

        <section className="d-close close p-close" aria-labelledby="close-title">
          <svg viewBox="0 380 1440 180" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 440C140 410 260 430 400 404C540 380 640 420 780 410C920 400 1020 376 1160 398C1280 416 1370 398 1440 406V560H0Z" fill="#5f7389" />
            <path d="M0 486C120 470 220 448 340 462C460 476 540 448 660 458C790 470 880 438 1000 450C1120 462 1220 440 1330 452C1380 458 1420 454 1440 456V560H0Z" fill="#33445a" />
            <path d="M0 528C140 510 260 522 400 504C540 488 640 516 780 510C920 504 1020 490 1160 502C1280 514 1370 502 1440 506V560H0Z" fill="#131c25" />
          </svg>
          <h2 id="close-title">Ask your agent for an app.</h2>
          <p>Set it up once, then keep the tab open and ask.</p>
          <div className="d-btns">
            <a className="d-btn big fun" href={SETUP}>Set up an agent<Arrow /></a>
            <a className="d-src" href="/">What Noveo is</a>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
