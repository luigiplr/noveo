// noveo.dev/llms.txt and /llms-full.txt (llmstxt.org): what Noveo is and where its pages are, in
// Markdown, for answer engines and agents. Built from the same data as the pages (src/seo.ts, the
// stacks in src/landing/platforms.ts, the hub index), so it can't drift from them. The full one
// adds what each stack's page says: what it does, where a project starts, and how it ships.
import { pagePath, parseSource } from "@/plugins/source";
import { hubEntries } from "@/landing/hub/data";
import { PLATFORMS } from "@/landing/platforms";
import { application, GITHUB, SITE } from "@/seo";

/** A description on one line, for a list item. */
const oneLine = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

function stacks(full: boolean) {
  if (!full) return PLATFORMS.map((p) => `- [${p.name}](${SITE}/build/${p.slug}): ${p.lede}`).join("\n");
  return PLATFORMS.map((p) => [
    `### ${p.name}`,
    "",
    `${p.title}. ${p.lede} Page: ${SITE}/build/${p.slug}`,
    "",
    `Runs on ${p.runtime.name}, in Linux in your tab.`,
    "",
    ...p.caps.map(([b, s]) => `- ${b}: ${s}`),
    "",
    "Where a project starts:",
    "",
    ...p.starts.map(([b, s]) => `- ${b}: ${s}`),
    "",
    `Shipping: ${p.ship}`,
    ...(p.note ? ["", p.note] : []),
  ].join("\n")).join("\n\n");
}

async function llmsText({ full }: { full: boolean }): Promise<string> {
  const entries = await hubEntries();
  const packages = entries.flatMap((e) => {
    const src = parseSource(e.id);
    return src ? [`- [${e.displayName ?? e.name}](${SITE}${pagePath(src)}): ${oneLine(e.description)}`] : [];
  });
  const templates = entries.flatMap((e) => e.templates.map((t) => `- [${t.name}](${SITE}/templates/${t.slug}): ${oneLine(t.description || e.description)}`));

  return `# Noveo

> ${application.description} Linux, Node, PHP, the agent and your app run in the page you have open, compiled to WebAssembly. Free, open source (Apache-2.0), and no account needed.

Key facts:

${application.featureList.map((f) => `- ${f}`).join("\n")}
- Private by design: no server of Noveo's sees your code, chats or keys. Model calls go from your browser to the provider you pick.
- Every feature works without an account, on your own keys and sign-ins. Optional paid plans add Noveo credits (models without your own key) and Noveo hosting.
- ${application.browserRequirements}
- Built-in skills are also an MCP server for agents outside the browser: \`claude mcp add --transport http noveo ${SITE}/mcp/skills\`
${full ? "" : `\nThe full version, with what each stack's page says: ${SITE}/llms-full.txt\n`}
## Start

- [Open the app](${SITE}/app): start building, no sign-up
- [Homepage](${SITE}/): what Noveo is and how it works

## Stacks

${stacks(full)}

## Packages

- [Plugin catalog](${SITE}/plugins): tools, skills, commands, templates and design systems, listed by their authors
${packages.join("\n")}
${templates.length ? `\n## Templates\n\n${templates.join("\n")}\n` : ""}
## Source

- [GitHub repository](${GITHUB}): the code, the README and how to run it locally

## Optional

- [Privacy Policy](${SITE}/privacy): what stays in your browser, what leaves it, and what Noveo keeps
- [Terms of Use](${SITE}/terms)
`;
}

/** The response for one of the llms routes. */
export async function llmsResponse(full: boolean) {
  return new Response(await llmsText({ full }), { headers: { "content-type": "text/markdown; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
