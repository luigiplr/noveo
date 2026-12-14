import { LegalShell, Section } from "@/components/legal/LegalShell";

export const metadata = { title: "Privacy Policy · Noveo", description: "What Noveo keeps, and where your data goes." };

export default function Privacy() {
  return (
    <LegalShell title="Privacy Policy" other={{ href: "/terms", label: "Terms of Use" }}>
      <p className="mb-8 text-[15px] leading-relaxed text-pretty text-muted-foreground">
        Noveo has no accounts and no servers of ours that see your work. This page says what stays in your browser, what leaves it, and where it goes.
      </p>

      <Section n={1} title="What stays in your browser">
        <p>Your projects, chats, settings, API keys, sign-in tokens, deploy tokens, database URLs and app secrets are stored in this browser’s own storage (IndexedDB, OPFS and localStorage) on your device. We never receive them. Anyone with access to this browser profile can, so treat it like any device that holds your passwords.</p>
      </Section>

      <Section n={2} title="What leaves it, and where it goes">
        <p>Everything below goes from your browser, or from your own computer through the optional Relay app or Network extension, straight to the service named. None of it passes through us.</p>
        <ul>
          <li><strong>Your AI provider</strong> receives your prompts, the files and context the agent sends, and its tool calls. Web searches the agent runs go through that provider too.</li>
          <li><strong>Sites the agent reaches</strong> for you (a page it fetches, the npm registry for packages) see an ordinary request from you. So do the places packages are published, when you browse or install one.</li>
          <li><strong>Packages you install</strong> get only the access you allow when you install them, and handle what they receive under their authors’ terms.</li>
          <li><strong>Services you connect</strong> (Vercel, Cloudflare, Railway, GitHub, your database) receive what you send them, such as your app’s code on deploy.</li>
        </ul>
        <p>Each of those services handles your data under its own privacy policy.</p>
      </Section>

      <Section n={3} title="What we see">
        <p>noveo.dev and its package catalog are static files served by Cloudflare. Like any website, serving them means the host processes standard request data (your IP address, browser, the files requested and when) for delivery and security, under <a href="https://www.cloudflare.com/privacypolicy/">Cloudflare’s privacy policy</a>.</p>
        <p>We don’t use analytics, tracking pixels, advertising or cookies of our own, and we don’t sell or share data, because we don’t collect any.</p>
      </Section>

      <Section n={4} title="The Relay and the extension">
        <p>Noveo Relay and the Noveo Network extension are optional. When a site won’t answer a request from a browser tab, they make it from your own computer and network instead. The Relay answers only Noveo’s pages and the pairing token kept in your browser; the extension works only on Noveo’s pages. Neither logs your credentials or sends anything to us.</p>
      </Section>

      <Section n={5} title="Your choices">
        <p>You can sign out of a provider or forget a token in Settings at any time. To remove everything, clear this site’s data in your browser’s settings. That deletes your projects too, so download or push anything you want to keep first.</p>
      </Section>

      <Section n={6} title="Changes and contact">
        <p>If this changes, the date at the top changes with it, and Noveo asks you to agree again when the change matters. Questions: open an issue at <a href="https://github.com/luigiplr/noveo/issues">github.com/luigiplr/noveo/issues</a>.</p>
      </Section>
    </LegalShell>
  );
}
