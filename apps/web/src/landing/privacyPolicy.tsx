// The Privacy Policy's text (/privacy, PrivacyPage.tsx), apart from the frame that shows it, so the
// page can set it in the landing's look. Each Section is the frame's own numbered section.
import type { ReactNode } from "react";

type SectionProps = { n: number; title: string; children: ReactNode };

export function PrivacyPolicy({ Section, Lede }: { Section: (p: SectionProps) => ReactNode; Lede: (p: { children: ReactNode }) => ReactNode }) {
  return (
    <>
      <Lede>
        Noveo works without signing up. Your projects, chats and keys stay in your browser. When you agree to the terms, we give your browser an anonymous account: a random id and a session, with nothing that names you. If you sign in to host sites, we keep what an account and hosting need, and nothing more. This page says what stays in your browser, what leaves it, what we keep, for how long, and what you can ask of us.
      </Lede>

      <Section n={1} title="Who we are">
        <p>Noveo is run by Luigi Poole, as a sole proprietor, PO Box 2114, Stn Main, Sidney BC V8L 3S6, Canada (“we”, “us”). We decide how the personal information described here is used, which makes us responsible for it under Canada’s PIPEDA, British Columbia’s Personal Information Protection Act and, for people in the European Union or the United Kingdom, the GDPR and the UK GDPR. Write to <a href="mailto:hello@noveo.dev">hello@noveo.dev</a> about anything on this page. We are the person accountable for privacy at Noveo.</p>
        <p>This policy covers noveo.dev and the app on it, its package catalog, Noveo accounts, hosting on noveo.site, the WordPress host on wp.noveo.dev, the Noveo Relay app and the Noveo Network extension. It doesn’t cover the services you connect (section 3), which have their own policies. A site you publish is yours: if it collects anything from its visitors, you are responsible for that and for telling them.</p>
      </Section>

      <Section n={2} title="What stays in your browser">
        <p>Your projects, chats, settings, API keys, sign-in tokens, deploy tokens, database URLs and app secrets are stored in this browser’s own storage (IndexedDB, OPFS and localStorage) on your device. A WordPress project’s site is kept the same way, in the storage of wp.noveo.dev. We never receive any of it, with or without an account. Anyone with access to this browser profile can, so treat it like any device that holds your passwords.</p>
      </Section>

      <Section n={3} title="What leaves it, and where it goes">
        <p>Everything below goes from your browser, or from your own computer through the optional Relay app or Network extension, straight to the service named. None of it passes through us, except your account and the services in sections 5 to 7.</p>
        <ul>
          <li><strong>Your AI provider</strong> receives your prompts, the files and context the agent sends, and its tool calls, when you connect your own account or key. Web searches the agent runs go through that provider, or the search service you connect.</li>
          <li><strong>Claude Code, Codex, OpenCode and pi</strong>, if you switch the agent to one, download from the npm registry and run in this browser’s Linux. They send your prompts and project files to the providers whose keys you gave them, and may report usage and errors to their makers under those makers’ terms.</li>
          <li><strong>Sites the agent reaches</strong> for you (a page it fetches, the npm registry for packages) see an ordinary request from you. So do the places packages are published, when you browse or install one. The Linux in your tab can reach the internet, and your local network if you let it, the same way.</li>
          <li><strong>Packages you install</strong> get only the access you allow when you install them, and handle what they receive under their authors’ terms.</li>
          <li><strong>Services you connect</strong> (Vercel, Cloudflare, Railway, GitHub, your database) receive what you send them, such as your app’s code on deploy.</li>
          <li><strong>WordPress projects</strong> run from wp.noveo.dev, which serves only the files that run WordPress in your browser. A live WordPress site you link is reached straight from your browser.</li>
          <li><strong>Agents you run</strong>, on your computer through the Relay or in your browser’s own assistant, can use the open tab’s tools when you allow it. What they read from the tab then goes to them and to the providers behind them, under their terms.</li>
        </ul>
        <p>Each of those services handles your data under its own privacy policy.</p>
      </Section>

      <Section n={4} title="Shared sessions">
        <p>When you share a session or join one, the browsers in it find each other through public Nostr relays run by third parties, and connect directly with WebRTC. The relays see only encrypted connection offers. Your project, chat and presence travel encrypted end to end with a key that is only in the invite link. The browsers in a session see each other’s IP addresses, as any direct connection does, and the relays and Cloudflare’s STUN servers see yours.</p>
        <p>If the browsers can’t reach each other directly, Noveo gets short-lived relay credentials from Cloudflare’s TURN service, and the encrypted traffic passes through Cloudflare. Asking for them sends your IP address, which is used only to limit how often credentials can be asked for. We don’t see what’s in a session.</p>
      </Section>

      <Section n={5} title="Your Noveo account">
        <p>When you agree to the terms, Noveo creates an anonymous account for your browser. It has a random id, the name “Anonymous” and a placeholder address, and a session with the IP address and browser it started from. It holds none of your projects, chats or keys. Before it’s created, Cloudflare Turnstile may check that a person is there; Cloudflare handles that check and what it collects. If you sign in later, your browser moves to that account and the anonymous one is deleted.</p>
        <p>You only need to sign in to host sites on noveo.site, or for Pro when it’s offered. You can sign in with GitHub, Google or OpenAI, with a code sent to your email, or with a passkey. When you do, we keep:</p>
        <ul>
          <li>your email address, and the name and picture your sign-in provider shares, if you sign in with one;</li>
          <li>for a sign-in provider, its account id and the tokens it gives us, used only to sign you in;</li>
          <li>for a passkey, its public key (your device keeps the private key);</li>
          <li>your sign-in sessions, each with the IP address and browser it started from, to keep your account secure;</li>
          <li>sign-in codes, which work for ten minutes.</li>
        </ul>
        <p>To stop abuse, we also count requests to sign in, and to start anonymous accounts, by IP address. Each counter holds the address, the kind of request, a count and when it was last used, and is deleted within two hours.</p>
        <p>Your session, anonymous or signed in, is kept in cookies on noveo.dev. Sign-in codes, and the warning before an unused free site comes down, are emailed through Cloudflare Email Sending. Account data is stored in Cloudflare D1, a database run by Cloudflare. The sign-in provider you choose learns that you signed in to Noveo.</p>
      </Section>

      <Section n={6} title="Hosting on noveo.site">
        <p>When you publish a site, we store its files (and, for a site with server code, that code) with Cloudflare, and keep its name, which project it came from and when it changed. Before a free account’s first publish of a new site, Cloudflare Turnstile may check that a person is there. A published site is public: anyone can visit it. Visitors’ requests are handled by Cloudflare, and we don’t add analytics or tracking to your site. Free sites carry a small “Made with Noveo” link.</p>
      </Section>

      <Section n={7} title="Pro, AI credits and payments">
        <p>Pro isn’t offered yet, so none of this happens today. When it is, this is what applies.</p>
        <p><strong>AI credits.</strong> When you use Noveo’s credits instead of your own key, your requests go through Cloudflare AI Gateway to the model’s provider (such as Anthropic), billed to us. The gateway is set to keep no logs and no copies of prompts or answers, and to send requests under zero data retention where the provider offers it. We record each request’s model, size and cost, to charge your credits, but not its content.</p>
        <p><strong>Payments.</strong> Payments are handled by Stripe. Your card details go to Stripe, never to us. We keep your Stripe customer id, your plan and its status, and your credit balance and its history. Stripe keeps its own records of payments under <a href="https://stripe.com/privacy">Stripe’s privacy policy</a>.</p>
      </Section>

      <Section n={8} title="What we see as a website">
        <p>noveo.dev, its package catalog, the files Linux boots from (on assets.noveo.dev) and noveo.site are served by Cloudflare. Like any website, serving them means the host processes standard request data (your IP address, browser, the address requested and when) for delivery and security, under <a href="https://www.cloudflare.com/privacypolicy/">Cloudflare’s privacy policy</a>. Our server code keeps short-lived logs of requests and errors with Cloudflare, which we read only to fix problems.</p>
        <p>We count page views and how fast pages load with Cloudflare Web Analytics, on noveo.dev’s pages. It uses no cookies and nothing stored in your browser. On the public marketing pages, PostHog also counts page views, how fast they load, and Start building and GitHub clicks; there it runs without cookies or person profiles and keeps nothing in your browser.</p>
      </Section>

      <Section n={9} title="Usage recording in the app, and feedback">
        <p>When you send the first message in a new project, the app tells PostHog that a project was started, so we know whether people who open Noveo begin something. That count carries the time, your browser and its version, your system, your kind of device and your time zone. It doesn’t carry your message, the project, the page’s address or an id, and keeps nothing in your browser. PostHog uses your IP address and browser to tell one day’s visitors apart, then discards the address. Nothing is counted if your browser sends Do Not Track, or after you decline when Noveo asks or turn off Settings › General › Share how you use Noveo.</p>
        <p id="app">Everything else PostHog does in the app happens only if you accept when Noveo asks, or turn on Settings › General › Share how you use Noveo. Then it records your sessions and clicks, the errors Noveo’s own code runs into, and how fast pages load, with every word and every input masked, except the labels on Noveo’s own buttons, tabs and menus. Those are kept, and clicks on them are counted by name, so we can see which parts of Noveo people use and where they stop. A label that holds something you named, such as a project, file, site or your email, stays masked and isn’t counted. The preview, the chat, the code editor, the terminal and every key and password field are blocked, so they’re never recorded at all. Page titles and the project part of each address are removed before anything is sent. It keeps one random id in this browser’s local storage to link your visits, makes no person profile, and PostHog discards IP addresses. If your browser sends Do Not Track, nothing is recorded. Declining, or turning it off later, stops it and deletes that id.</p>
        <p>When you send feedback, PostHog receives your message and, if you’ve accepted recording, the session it came from, so we can see what went wrong. The form asks for no name or email. If you want a reply, put a way to reach you in the message.</p>
      </Section>

      <Section n={10} title="The Relay and the extension">
        <p>Noveo Relay and the Noveo Network extension are optional. When a site won’t answer a request from a browser tab, they make it from your own computer and network instead. The Relay answers only Noveo’s pages and the pairing key kept in your browser; the extension works only on Noveo’s pages. Neither logs your credentials or sends anything to us. The Relay checks GitHub for updates, so GitHub sees that request.</p>
        <p>If you turn on agents on this computer, the Relay lets agents on your machine use the open tab, on your computer only. If you pair a phone, the Relay serves a page on your local network while the pairing code is showing, and the phone keeps a cookie for that Relay. Nothing about either reaches us.</p>
      </Section>

      <Section n={11} title="Cookies and browser storage">
        <p>We set only the session cookies in section 5: one holds your session, the other a short-lived signed copy of it so pages load faster. They are needed for the account to work. We don’t use tracking pixels, advertising cookies or cookies from other companies on noveo.dev.</p>
        <p>Noveo also keeps, in this browser, your work and settings (section 2), whether you agreed to the terms and when, your answer to the usage question, and, only if you said yes, PostHog’s random id (section 9). These stay on your device. You can remove them by clearing this site’s data, which also removes your projects.</p>
      </Section>

      <Section n={12} title="Why we use it">
        <p>We use personal information only for the purposes below. For people in the EU and UK, the legal basis for each is:</p>
        <ul>
          <li><strong>Running your account and hosting</strong> (the anonymous account, sign-in, sessions, sites, emails about them): to provide the service you asked for, which is performance of our agreement with you.</li>
          <li><strong>Keeping Noveo safe</strong> (sign-in records, request counters, Turnstile, server logs): our legitimate interest in preventing abuse and keeping accounts secure.</li>
          <li><strong>Counting visits</strong> with Cloudflare Web Analytics and PostHog on the marketing pages: our legitimate interest in knowing what people read, with no cookies and no profile.</li>
          <li><strong>Counting projects started</strong> in the app: our legitimate interest in knowing whether Noveo is used, with no cookies, no profile and nothing about the project. Decline when Noveo asks to object.</li>
          <li><strong>Usage recording in the app</strong>: your consent, which you can withdraw at any time in Settings › General.</li>
          <li><strong>Feedback and email</strong>: our legitimate interest in answering you and fixing what you report.</li>
          <li><strong>Payments and records</strong>, once Pro is offered: our agreement with you, and our legal duty to keep tax and accounting records.</li>
        </ul>
        <p>We don’t sell or rent your data, and we don’t use it for advertising. We don’t use it to make decisions about you by automated means that have legal or similarly significant effects. Turnstile’s check is automatic; if it stops you, try again or write to us.</p>
      </Section>

      <Section n={13} title="Who receives it">
        <p>We share personal information only with the services that run Noveo for us, to run it:</p>
        <ul>
          <li><strong>Cloudflare</strong>: hosting, the account database, email sending, Turnstile, TURN, Web Analytics and, once Pro is offered, AI Gateway;</li>
          <li><strong>PostHog</strong>: marketing-page counts, the count of projects started, usage recording with your consent, and feedback;</li>
          <li><strong>Google</strong> (Google Workspace): it receives the email you send to noveo.dev addresses;</li>
          <li><strong>GitHub</strong>: issues you open on our repository, and the Relay’s update checks;</li>
          <li><strong>Stripe</strong>, and the model providers behind AI credits, once Pro is offered.</li>
        </ul>
        <p>We may also disclose information when the law requires it, or to protect people or the service from harm. If Noveo is ever sold or transferred, this policy would continue to apply to the information we hold, and we would tell you first.</p>
      </Section>

      <Section n={14} title="Where it’s processed">
        <p>We are in Canada. Cloudflare, PostHog, Google, GitHub and Stripe process data in many countries, including the United States (PostHog’s servers for Noveo are in the US). Data there can be accessed by that country’s courts and authorities under its laws. For data from the EU and UK, we rely on the data protection terms these providers offer, including the standard contractual clauses approved for such transfers.</p>
      </Section>

      <Section n={15} title="How long we keep it">
        <ul>
          <li><strong>An anonymous account</strong> and its session are deleted automatically about a week after the browser last used it.</li>
          <li><strong>A signed-in account</strong> stays until you delete it. Each session stops working after a week without use, and signing out deletes it.</li>
          <li><strong>Sign-in codes</strong> work for ten minutes.</li>
          <li><strong>Request counters</strong> by IP address, which limit how often sign-in can be tried, are deleted within two hours.</li>
          <li><strong>A free site</strong> that isn’t published again for six months comes down; we email you two weeks before. We keep a site’s last ten versions for rolling back, and older files are deleted by a daily cleanup.</li>
          <li><strong>Server logs</strong> are kept by Cloudflare for a few days.</li>
          <li><strong>PostHog</strong> keeps recordings, counts and feedback for the retention period of the plan we use, then deletes them.</li>
          <li><strong>Email you send us</strong> is kept as long as we need it to deal with what you asked.</li>
          <li><strong>Payment records</strong>, once Pro is offered, are kept as tax and accounting law requires (in Canada, generally six years).</li>
        </ul>
        <p>Deleting your account in Settings › Noveo deletes it at once, with your sessions, linked sign-ins and passkeys, and takes your published sites down. Their files are deleted by the next cleanup, within about two days. Clearing this site’s data in your browser removes everything kept there, including your projects, so download or push anything you want to keep first.</p>
      </Section>

      <Section n={16} title="Your rights">
        <p>Wherever you live, you can ask us for a copy of the personal information we hold about you, ask us to correct it, ask us to delete it, or withdraw a consent you gave. Write to <a href="mailto:hello@noveo.dev">hello@noveo.dev</a>. We answer within 30 days, and may ask you to confirm the request from your account’s email address. We don’t charge for this. An anonymous account names no one, so we can only find it if you give us its id.</p>
        <p><strong>In Canada</strong>, if you aren’t happy with our answer, you can complain to the Office of the Privacy Commissioner of Canada (<a href="https://www.priv.gc.ca">priv.gc.ca</a>) or, in British Columbia, to the Office of the Information and Privacy Commissioner for BC (<a href="https://www.oipc.bc.ca">oipc.bc.ca</a>).</p>
        <p><strong>In the EU and UK</strong>, you also have the right to restrict or object to our use of your information, and to receive what you gave us in a portable format. You can complain to the data protection authority where you live or work, or, in the UK, to the Information Commissioner’s Office.</p>
        <p><strong>In California</strong> and other US states with privacy laws, we don’t sell or share personal information, as those laws define the words, and the rights above are open to you too.</p>
      </Section>

      <Section n={17} title="Children">
        <p>Noveo is for adults: the terms require you to be at least 18. We don’t knowingly collect personal information from anyone younger. If you think someone under 18 has given us any, write to us and we will delete it.</p>
      </Section>

      <Section n={18} title="Security">
        <p>Everything travels over HTTPS. Your keys and work never reach our servers. Session cookies can’t be read by scripts, passkeys keep their private key on your device, and only we can reach the account database. No system is perfectly secure. If a breach of our safeguards puts you at real risk of significant harm, we will tell you and the regulators as the law requires.</p>
      </Section>

      <Section n={19} title="Changes and contact">
        <p>If this changes, the date at the top changes with it, and Noveo asks you to agree again when the change matters.</p>
        <p>Noveo is run by Luigi Poole, as a sole proprietor, PO Box 2114, Stn Main, Sidney BC V8L 3S6, Canada. Privacy questions and requests: <a href="mailto:hello@noveo.dev">hello@noveo.dev</a>.</p>
      </Section>
    </>
  );
}
