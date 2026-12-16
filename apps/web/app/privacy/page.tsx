import { LegalShell, Section } from "@/components/legal/LegalShell";
import { openGraph } from "@/seo";

const title = "Privacy Policy · Noveo", description = "What stays in your browser, what leaves it and where it goes, and what Noveo keeps. Your projects, chats and keys are stored on your device.";
export const metadata = { title, description, alternates: { canonical: "/privacy" }, openGraph: openGraph(title, description, "/privacy") };

export default function Privacy() {
  return (
    <LegalShell title="Privacy Policy" other={{ href: "/terms", label: "Terms of Use" }}>
      <p className="mb-8 text-[15px] leading-relaxed text-pretty text-muted-foreground">
        Noveo works without signing up. When you agree to these terms, we give your browser an anonymous account: a random id and a session, with nothing that names you. If you sign up for Pro, we keep what an account, hosting, AI credits and billing need, and nothing more. This page says what stays in your browser, what leaves it, and what we keep.
      </p>

      <Section n={1} title="What stays in your browser">
        <p>Your projects, chats, settings, API keys, sign-in tokens, deploy tokens, database URLs and app secrets are stored in this browser’s own storage (IndexedDB, OPFS and localStorage) on your device. We never receive them, with or without an account. Anyone with access to this browser profile can, so treat it like any device that holds your passwords.</p>
      </Section>

      <Section n={2} title="What leaves it, and where it goes">
        <p>Everything below goes from your browser, or from your own computer through the optional Relay app or Network extension, straight to the service named. None of it passes through us, except your account and the Pro services in sections 3 to 6.</p>
        <ul>
          <li><strong>Your AI provider</strong> receives your prompts, the files and context the agent sends, and its tool calls, when you connect your own account or key. Web searches the agent runs go through that provider too.</li>
          <li><strong>Claude Code, Codex, OpenCode and pi</strong>, if you switch the agent to one, download from the npm registry and run in this browser’s Linux. They send your prompts and project files to the providers whose keys you gave them, and may report usage and errors to their makers under those makers’ terms.</li>
          <li><strong>Sites the agent reaches</strong> for you (a page it fetches, the npm registry for packages) see an ordinary request from you. So do the places packages are published, when you browse or install one.</li>
          <li><strong>Packages you install</strong> get only the access you allow when you install them, and handle what they receive under their authors’ terms.</li>
          <li><strong>Services you connect</strong> (Vercel, Cloudflare, Railway, GitHub, your database) receive what you send them, such as your app’s code on deploy.</li>
        </ul>
        <p>Each of those services handles your data under its own privacy policy.</p>
      </Section>

      <Section n={3} title="Your Noveo account">
        <p>When you agree to these terms, Noveo creates an anonymous account for your browser. It has a random id, the name “Anonymous” and a placeholder address, and a session with the IP address and browser it started from. It holds none of your projects, chats or keys. Before it’s created, Cloudflare Turnstile may check that a person is there; Cloudflare handles that check and what it collects. If you sign in later, your browser moves to that account and the anonymous one is deleted.</p>
        <p>You only need to sign in to host sites on noveo.site, or for Pro’s AI credits. When you do, we keep:</p>
        <ul>
          <li>your email address, and the name and picture your sign-in provider shares (GitHub, Google or OpenAI), if you sign in with one;</li>
          <li>for a sign-in provider, its account id and the tokens it gives us, used only to sign you in;</li>
          <li>for a passkey, its public key (your device keeps the private key);</li>
          <li>your sign-in sessions, each with the IP address and browser it started from, to keep your account secure;</li>
          <li>short-lived sign-in codes, and per-address counters that limit how often codes can be asked for.</li>
        </ul>
        <p>Your session, anonymous or signed in, is kept in a cookie on noveo.dev. Sign-in codes, and the warning before an unused free site comes down, are emailed through Cloudflare Email Sending. Account data is stored in Cloudflare D1, a database run by Cloudflare.</p>
      </Section>

      <Section n={4} title="Hosting on noveo.site">
        <p>When you publish a site, we store its files (and, for a site with server code, that code) with Cloudflare, and keep its name, which project it came from and when it changed. Before a free account’s first publish of a new site, Cloudflare Turnstile checks that a person is there; Cloudflare handles that check. A published site is public: anyone can visit it. Visitors’ requests are handled by Cloudflare, and we don’t add analytics or tracking to your site.</p>
      </Section>

      <Section n={5} title="AI credits">
        <p>When you use Noveo’s credits instead of your own key, your requests go through Cloudflare AI Gateway to the model’s provider (such as Anthropic), billed to us. The gateway is set to keep no logs and no copies of prompts or answers, and to send requests under zero data retention where the provider offers it. We record each request’s model, size and cost, to charge your credits, but not its content.</p>
      </Section>

      <Section n={6} title="Payments">
        <p>Payments are handled by Stripe. Your card details go to Stripe, never to us. We keep your Stripe customer id, your plan and its status, and your credit balance and its history. Stripe keeps its own records of payments under <a href="https://stripe.com/privacy">Stripe’s privacy policy</a>.</p>
      </Section>

      <Section n={7} title="What we see as a website">
        <p>noveo.dev and its package catalog are served by Cloudflare. Like any website, serving them means the host processes standard request data (your IP address, browser, the files requested and when) for delivery and security, under <a href="https://www.cloudflare.com/privacypolicy/">Cloudflare’s privacy policy</a>.</p>
        <p>We count page views and how fast pages load with Cloudflare Web Analytics and PostHog. On the public marketing pages alone, PostHog also counts Start building and GitHub clicks. It runs without cookies or person profiles and keeps nothing in local storage; it doesn’t autocapture clicks or text, record sessions, or run in the app. We don’t use tracking pixels or advertising, and we don’t set cookies other than the session cookie above. We don’t sell or rent your data, and we share it only with the services that run Noveo for us (Cloudflare, PostHog, Stripe, and the model providers behind AI credits), to run it.</p>
      </Section>

      <Section n={8} title="The Relay and the extension">
        <p>Noveo Relay and the Noveo Network extension are optional. When a site won’t answer a request from a browser tab, they make it from your own computer and network instead. The Relay answers only Noveo’s pages and the pairing token kept in your browser; the extension works only on Noveo’s pages. Neither logs your credentials or sends anything to us.</p>
      </Section>

      <Section n={9} title="Keeping and deleting">
        <p>We keep account data while you have an account. Deleting your account in Settings › Noveo removes it at once, with your sessions, linked sign-ins, passkeys, published sites and credit balance. Cancel Pro first in Settings › Plan and credits; Stripe keeps payment records as tax and accounting law requires. An anonymous account is deleted once it goes unused for about a week, with its sessions. Clearing this site’s data in your browser removes everything kept there, including your projects, so download or push anything you want to keep first.</p>
      </Section>

      <Section n={10} title="Your rights, and where data is">
        <p>You can ask for a copy of what we keep about you, ask us to correct it, or ask us to delete it, by writing to the address below. Cloudflare and Stripe run their services in many countries, including the United States, so your data may be processed outside Canada, under their safeguards.</p>
      </Section>

      <Section n={11} title="Changes and contact">
        <p>If this changes, the date at the top changes with it, and Noveo asks you to agree again when the change matters.</p>
        <p>Noveo is run by Luigi Poole, as a sole proprietor, PO Box 2114, Stn Main, Sidney BC V8L 3S6, Canada. Privacy questions and requests: <a href="mailto:hello@noveo.dev">hello@noveo.dev</a>.</p>
      </Section>
    </LegalShell>
  );
}
