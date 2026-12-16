import { LegalShell, Section } from "@/components/legal/LegalShell";
import { openGraph } from "@/seo";

const title = "Terms of Use · Noveo", description = "The terms for using Noveo, the free, open-source AI app builder that runs in your browser.";
export const metadata = { title, description, alternates: { canonical: "/terms" }, openGraph: openGraph(title, description, "/terms") };

export default function Terms() {
  return (
    <LegalShell title="Terms of Use" other={{ href: "/privacy", label: "Privacy Policy" }}>
      <p className="mb-8 text-[15px] leading-relaxed text-pretty text-muted-foreground">
        These terms cover your use of Noveo at noveo.dev, its package catalog, Noveo accounts, hosting on noveo.site, the WordPress host on wp.noveo.dev, Pro (more hosting and AI credits) once it’s offered, the Noveo Relay app and the Noveo Network extension (together, “Noveo”). Noveo is run by Luigi Poole, as a sole proprietor (“we”, “us”). By using Noveo you agree to them, and to the <a href="/privacy" className="text-foreground underline decoration-border underline-offset-2">Privacy Policy</a>, which explains what happens to your data. If you don’t agree, don’t use it.
      </p>

      <Section n={1} title="What Noveo is">
        <p>Noveo is open-source software that runs in your browser. An AI agent writes and runs apps on a Linux system inside the tab, using a model account you connect or, once Pro is offered, Noveo’s AI credits. Without signing in we hold only your anonymous account, and no server of ours sees your code, chats or keys. Hosting on noveo.site, and later Pro, are services we run for you, in sections 5 to 7.</p>
        <p>The source code is available under the Apache License 2.0 at <a href="https://github.com/luigiplr/noveo">github.com/luigiplr/noveo</a>, except the WordPress host, which is under the GPL. Those licenses govern the code. These terms govern your use of the service we host.</p>
      </Section>

      <Section n={2} title="Who can use it">
        <p>You must be at least 16, and old enough to agree to these terms where you live. You must also be old enough to use the AI provider and other services you connect. If you use Noveo for an organization, you confirm you may accept these terms for it.</p>
      </Section>

      <Section n={3} title="Your AI provider and other services">
        <p>You can connect an account or API key from a provider such as OpenAI, Anthropic or another service you choose, and your browser talks to it directly. Your use of that provider is under <strong>its</strong> terms, and you pay it for what you use, including the cost of anything the agent does on your behalf. AI credits (section 7) will be the one way to use models through us instead.</p>
        <p>The same goes for anything else you connect: hosting (Vercel, Cloudflare, Railway), GitHub, databases, WordPress sites, agents on your computer, or any site the agent reaches for you. We aren’t a party to your agreements with them and aren’t responsible for their services, prices, outages or decisions.</p>
      </Section>

      <Section n={4} title="Experimental sign-ins">
        <p>Some sign-in options are marked experimental. They use another app’s sign-in rather than one the provider made for Noveo, and providers haven’t approved them for this use. The provider may revoke your token, limit your account or suspend it.</p>
        <p>They are never the default, and Noveo warns you before each one starts. If you use one, you accept that risk and are responsible for it, and you agree that we aren’t liable for anything a provider does to your account as a result.</p>
      </Section>

      <Section n={5} title="Noveo accounts">
        <p>Everything that works without signing in stays free and never asks you to sign up. Agreeing to these terms gives your browser an anonymous account, described in the Privacy Policy. Signing in is only for hosting on noveo.site and, once it’s offered, for Pro. Keep your sign-in methods safe: you’re responsible for what happens under your account. Give us an email address that works, since sign-in codes and notices about your sites go there.</p>
        <p>You can delete your account at any time in Settings › Noveo.</p>
      </Section>

      <Section n={6} title="Hosting on noveo.site">
        <p>Sites you publish are public, and you’re responsible for them and what they do, including anything they collect from their visitors. They must follow the acceptable use rules below; no phishing pages, malware, spam or content you don’t have the right to publish. You let us store, copy and serve your site’s files and code, only to host it for you.</p>
        <p>Each site runs within limits on size, requests and computing time, and we may slow, pause or remove a site that breaks these terms, harms others or puts the service at risk, with notice when we reasonably can. A signed-in account can host a few small sites for free, each with a small “Made with Noveo” link. A free site that isn’t published for six months comes down; we email you two weeks before, and publishing it again keeps it up. We keep the last ten versions of each site for rolling back. Free hosting is offered as is and its limits can change. Sites go when your account is deleted; keep your own copy of anything you publish.</p>
        <p>To report a site that breaks these terms or infringes your rights, write to <a href="mailto:hello@noveo.dev">hello@noveo.dev</a> with its address and what’s wrong.</p>
      </Section>

      <Section n={7} title="Pro and AI credits">
        <p>Pro isn’t offered yet. When it is, this section applies to it.</p>
        <p>Pro raises the hosting limits, removes the “Made with Noveo” link and includes AI credits each month, at the price shown before you subscribe, plus any taxes. Stripe bills it in advance each month until you cancel. You can cancel any time in Settings › Plan and credits; Pro then lasts to the end of the month you paid for. Payments aren’t refunded for part of a month, except where the law requires. If the price changes, we’ll tell you by email at least 30 days before it applies to you, and you can cancel before then. Pro sites don’t expire, but sites past the free limits can go if Pro ends.</p>
        <p>Credits pay for model requests made through Noveo, at the prices shown in Settings, which can change for requests made after the change. Pro’s monthly credits reset each billing month and don’t carry over. Credits you buy as a top-up don’t expire while your account is open. Credits have no cash value, can’t be transferred, and aren’t refunded once bought, except where the law requires. Using credits, you also agree to the model provider’s usage rules, and we may stop requests that break them.</p>
      </Section>

      <Section n={8} title="What the agent makes">
        <p>AI output can be wrong, insecure, incomplete or similar to someone else’s work. The agent can run commands, change and delete files, install packages and deploy to accounts you connect. <strong>Review what it makes before you rely on it, publish it or deploy it.</strong> You’re responsible for the apps you build and deploy with Noveo and for how they’re used.</p>
        <p>What you make is yours. We claim no rights in your code, prompts or apps. Whatever rights you have in AI output come from you and your provider’s terms, not from us.</p>
      </Section>

      <Section n={9} title="Packages">
        <p>Packages (extensions, skills, templates, prompts and themes) are made by third parties, not by us. The catalog lists them automatically and we don’t review them unless they’re marked Reviewed, which is not a guarantee either. Each comes under its author’s own license and terms. You decide what to install and what access to allow, and you use packages at your own risk.</p>
        <p>If you publish a package for Noveo, you let us list and link to it and show its name, description, author and other public details, and you’re responsible for it. We may hide or remove any listing at any time, for any reason.</p>
      </Section>

      <Section n={10} title="Your data lives in your browser">
        <p>Your projects, chats, keys and settings are stored in this browser. Clearing site data, a browser reset, a full disk or a bug can lose them, and we can’t recover them for you. Keep copies of anything you care about, for example by pushing to GitHub or downloading a .zip. The <a href="/privacy">Privacy Policy</a> explains what leaves your browser and where it goes.</p>
      </Section>

      <Section n={11} title="Acceptable use">
        <p>Don’t use Noveo to:</p>
        <ul>
          <li>break the law or infringe anyone’s rights;</li>
          <li>build or spread malware, phishing, spam or tools to attack systems you don’t own;</li>
          <li>get around a provider’s limits or terms, or use accounts or keys that aren’t yours;</li>
          <li>harass, exploit or harm people, including children;</li>
          <li>collect people’s personal information without a lawful basis, or deceive people about who runs a site;</li>
          <li>overload, probe or attack noveo.dev, noveo.site or the services they talk to, or get around Noveo’s limits.</li>
        </ul>
      </Section>

      <Section n={12} title="Feedback">
        <p>If you send us ideas or feedback, we may use them to improve Noveo without owing you anything. Don’t put anything secret in feedback.</p>
      </Section>

      <Section n={13} title="No warranty">
        <p>Noveo is provided <strong>“as is” and “as available”</strong>, without warranties of any kind, express or implied, including merchantability, fitness for a particular purpose, non-infringement and that it will be accurate, secure, uninterrupted or error-free. It is experimental software. Features can change or stop working at any time.</p>
      </Section>

      <Section n={14} title="Limitation of liability">
        <p>To the fullest extent the law allows, the people who make and run Noveo aren’t liable for any indirect, incidental, special, consequential or punitive damages, or for lost data, profits, revenue, accounts or business, arising from your use of Noveo or anything it makes, even if told they were possible. That includes charges from AI providers or hosts, actions a provider takes on your account, packages made by others, and code the agent writes, runs or deploys.</p>
        <p>Where liability can’t be excluded, it is limited to the amount you paid us in the twelve months before the claim. Without Pro, that amount is zero.</p>
      </Section>

      <Section n={15} title="Indemnity">
        <p>If someone makes a claim against us because of how you used Noveo, what you built, deployed or published with it, or a breach of these terms, you agree to cover the resulting losses and reasonable costs, as far as the law allows.</p>
      </Section>

      <Section n={16} title="Changes and ending">
        <p>We may change these terms. The date at the top says when they last changed, and Noveo asks you to agree again when the change matters. You can stop using Noveo at any time: delete your account in Settings, and clear this site’s data. We may change, limit or stop the hosted service at any time; if we stop Pro, we’ll refund the unused part of the month you paid for. We may suspend or close an account that breaks these terms, and will tell you why unless the law or someone’s safety stops us.</p>
        <p>If part of these terms can’t be enforced, the rest still applies. These terms and the Privacy Policy are the whole agreement between us about Noveo.</p>
      </Section>

      <Section n={17} title="Law">
        <p>These terms are governed by the laws of British Columbia and the federal laws of Canada that apply there. Disputes go to the courts of British Columbia, unless the law where you live gives you the right to bring them where you live. Nothing in these terms takes away rights the law gives you as a consumer.</p>
      </Section>

      <Section n={18} title="Contact">
        <p>Luigi Poole (Noveo), PO Box 2114, Stn Main, Sidney BC V8L 3S6, Canada. Email <a href="mailto:hello@noveo.dev">hello@noveo.dev</a>, or open an issue at <a href="https://github.com/luigiplr/noveo/issues">github.com/luigiplr/noveo/issues</a>.</p>
      </Section>
    </LegalShell>
  );
}
