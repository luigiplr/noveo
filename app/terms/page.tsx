import { LegalShell, Section } from "@/components/legal/LegalShell";

export const metadata = { title: "Terms of Use · Noveo", description: "The terms for using Noveo." };

export default function Terms() {
  return (
    <LegalShell title="Terms of Use" other={{ href: "/privacy", label: "Privacy Policy" }}>
      <p className="mb-8 text-[15px] leading-relaxed text-pretty text-muted-foreground">
        These terms cover your use of Noveo at noveo.dev, its package catalog, the Noveo Relay app and the Noveo Network extension (together, “Noveo”). By using Noveo you agree to them. If you don’t agree, don’t use it.
      </p>

      <Section n={1} title="What Noveo is">
        <p>Noveo is open-source software that runs in your browser. An AI agent, using a model account you connect, writes and runs apps on a Linux system inside the tab. We host the site’s files. We don’t run servers that see your code, chats or keys.</p>
        <p>The source code is available under the Apache License 2.0 at <a href="https://github.com/luigiplr/noveo">github.com/luigiplr/noveo</a>. That license governs the code. These terms govern your use of the service we host.</p>
      </Section>

      <Section n={2} title="Your AI provider and other services">
        <p>Noveo doesn’t sell AI access. You connect an account or API key from a provider such as OpenAI, Anthropic or another service you choose, and your browser talks to it directly. Your use of that provider is under <strong>its</strong> terms, and you pay it for what you use, including the cost of anything the agent does on your behalf.</p>
        <p>The same goes for anything else you connect: hosting (Vercel, Cloudflare, Railway), GitHub, databases, or any site the agent reaches for you. We aren’t a party to your agreements with them and aren’t responsible for their services, prices, outages or decisions.</p>
      </Section>

      <Section n={3} title="Experimental sign-ins">
        <p>Some sign-in options are marked experimental. They use another app’s sign-in rather than one the provider made for Noveo, and providers haven’t approved them for this use. The provider may revoke your token, limit your account or suspend it.</p>
        <p>They are never the default, and Noveo warns you before each one starts. If you use one, you accept that risk and are responsible for it, and you agree that we aren’t liable for anything a provider does to your account as a result.</p>
      </Section>

      <Section n={4} title="What the agent makes">
        <p>AI output can be wrong, insecure, incomplete or similar to someone else’s work. The agent can run commands, change and delete files, install packages and deploy to accounts you connect. <strong>Review what it makes before you rely on it, publish it or deploy it.</strong> You’re responsible for the apps you build and deploy with Noveo and for how they’re used.</p>
        <p>What you make is yours. We claim no rights in your code, prompts or apps.</p>
      </Section>

      <Section n={5} title="Packages">
        <p>Packages (extensions, skills, templates, prompts and themes) are made by third parties, not by us. The catalog lists them automatically and we don’t review them unless they’re marked Reviewed, which is not a guarantee either. Each comes under its author’s own license and terms. You decide what to install and what access to allow, and you use packages at your own risk.</p>
        <p>If you publish a package for Noveo, you let us list and link to it and show its name, description, author and other public details, and you’re responsible for it. We may hide or remove any listing at any time, for any reason.</p>
      </Section>

      <Section n={6} title="Your data lives in your browser">
        <p>Your projects, chats, keys and settings are stored in this browser. Clearing site data, a browser reset, a full disk or a bug can lose them, and we can’t recover them for you. Keep copies of anything you care about, for example by pushing to GitHub or downloading a .zip. The <a href="/privacy">Privacy Policy</a> explains what leaves your browser and where it goes.</p>
      </Section>

      <Section n={7} title="Acceptable use">
        <p>Don’t use Noveo to:</p>
        <ul>
          <li>break the law or infringe anyone’s rights;</li>
          <li>build or spread malware, phishing, spam or tools to attack systems you don’t own;</li>
          <li>get around a provider’s limits or terms, or use accounts or keys that aren’t yours;</li>
          <li>harass, exploit or harm people, including children;</li>
          <li>overload, probe or attack noveo.dev or the services it talks to.</li>
        </ul>
        <p>You must be old enough to agree to these terms where you live, and old enough to use the AI provider you connect.</p>
      </Section>

      <Section n={8} title="No warranty">
        <p>Noveo is provided <strong>“as is” and “as available”</strong>, without warranties of any kind, express or implied, including merchantability, fitness for a particular purpose, non-infringement and that it will be accurate, secure, uninterrupted or error-free. It is experimental software. Features can change or stop working at any time.</p>
      </Section>

      <Section n={9} title="Limitation of liability">
        <p>To the fullest extent the law allows, the people who make and run Noveo aren’t liable for any indirect, incidental, special, consequential or punitive damages, or for lost data, profits, revenue, accounts or business, arising from your use of Noveo or anything it makes, even if told they were possible. That includes charges from AI providers or hosts, actions a provider takes on your account, packages made by others, and code the agent writes, runs or deploys.</p>
        <p>Where liability can’t be excluded, it is limited to the amount you paid us to use Noveo in the twelve months before the claim. Noveo is free, so that amount is normally zero.</p>
      </Section>

      <Section n={10} title="Indemnity">
        <p>If someone makes a claim against us because of how you used Noveo, what you built, deployed or published with it, or a breach of these terms, you agree to cover the resulting losses and reasonable costs, as far as the law allows.</p>
      </Section>

      <Section n={11} title="Changes and ending">
        <p>We may change these terms. The date at the top says when they last changed, and Noveo asks you to agree again when the change matters. You can stop using Noveo at any time by clearing this site’s data. We may change, limit or stop the hosted service at any time.</p>
        <p>If part of these terms can’t be enforced, the rest still applies.</p>
      </Section>

      <Section n={12} title="Contact">
        <p>Questions about these terms: open an issue at <a href="https://github.com/luigiplr/noveo/issues">github.com/luigiplr/noveo/issues</a>.</p>
      </Section>
    </LegalShell>
  );
}
