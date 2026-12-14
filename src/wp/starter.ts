// The files a new WordPress project starts with. A WordPress project's files are its site's
// wp-content: plugins/, themes/, mu-plugins/ (the database and uploads stay in the WordPress
// host). AGENTS.md tells fx what kind of project it is and how to see it run.
import type { WpSettings, WpStart } from "./protocol";

/** A folder name WordPress accepts for a plugin or theme. */
export function slugOf(name: string): string {
  return name.trim().toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "my-site";
}

const phpIdent = (slug: string) => slug.replace(/-/g, "_");

function agentsMd(name: string, s: WpSettings): string {
  const what =
    s.start === "plugin" ? `a WordPress plugin, \`plugins/${s.slug}/\`` :
    s.start === "theme" ? `a WordPress block theme, \`themes/${s.slug}/\`` :
    "a WordPress site's code";
  return `# ${name}

This project is ${what}. Its files are the site's \`wp-content\`: \`plugins/\`, \`themes/\`,
\`mu-plugins/\`. WordPress itself, the database and uploads live in the preview, not here.

- The preview runs WordPress ${"7.1"} on PHP ${s.php} in this browser tab, with SQLite in place of MySQL.
  Saved files reach it within a few seconds; the page reloads by itself.
- \`wp eval '<php>'\` runs PHP with WordPress loaded, in the preview's site
  (e.g. \`wp eval 'echo get_option("blogname");'\`). \`wp open /wp-admin/\` shows a page,
  \`wp reload\` reloads it, \`wp errors\` prints the PHP errors pages printed lately.
- There is no MySQL, no \`next dev\` and no web server in Linux. Use \`wp eval\` to check code runs.
- Follow WordPress coding standards: prefix functions and options with \`${phpIdent(s.slug ?? "site")}_\`,
  escape output (\`esc_html\`, \`esc_attr\`, \`esc_url\`), check capabilities and nonces on every form and AJAX handler.
`;
}

function plugin(name: string, slug: string): Record<string, string> {
  const fn = phpIdent(slug);
  return {
    [`plugins/${slug}/${slug}.php`]: `<?php
/**
 * Plugin Name:       ${name}
 * Description:       ${name}, made with Noveo.
 * Version:           0.1.0
 * Requires at least: 6.5
 * Requires PHP:      7.4
 * License:           GPL-2.0-or-later
 * Text Domain:       ${slug}
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( '${fn.toUpperCase()}_VERSION', '0.1.0' );

/**
 * A shortcode to start from: [${fn}].
 */
function ${fn}_shortcode() {
	return '<p class="${slug}">' . esc_html__( 'Hello from ${name.replace(/'/g, "\\'")}.', '${slug}' ) . '</p>';
}
add_shortcode( '${fn}', '${fn}_shortcode' );
`,
    [`plugins/${slug}/readme.txt`]: `=== ${name} ===
Requires at least: 6.5
Tested up to: 7.1
Requires PHP: 7.4
Stable tag: 0.1.0
License: GPL-2.0-or-later

${name}, made with Noveo.
`,
  };
}

function theme(name: string, slug: string): Record<string, string> {
  return {
    [`themes/${slug}/style.css`]: `/*
Theme Name: ${name}
Description: ${name}, made with Noveo.
Version: 0.1.0
Requires at least: 6.5
Requires PHP: 7.4
License: GPL-2.0-or-later
Text Domain: ${slug}
*/
`,
    [`themes/${slug}/theme.json`]: JSON.stringify({
      $schema: "https://schemas.wp.org/trunk/theme.json",
      version: 3,
      settings: {
        appearanceTools: true,
        layout: { contentSize: "680px", wideSize: "1120px" },
        color: { palette: [
          { slug: "base", name: "Base", color: "#ffffff" },
          { slug: "contrast", name: "Contrast", color: "#18181b" },
          { slug: "muted", name: "Muted", color: "#52525b" },
        ] },
        typography: { fontFamilies: [{ slug: "system", name: "System", fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif" }] },
      },
      styles: {
        color: { background: "var(--wp--preset--color--base)", text: "var(--wp--preset--color--contrast)" },
        typography: { fontFamily: "var(--wp--preset--font-family--system)", lineHeight: "1.6" },
        spacing: { padding: { left: "24px", right: "24px" } },
      },
      templateParts: [{ name: "header", area: "header" }, { name: "footer", area: "footer" }],
    }, null, "\t") + "\n",
    [`themes/${slug}/templates/index.html`]: `<!-- wp:template-part {"slug":"header"} /-->
<!-- wp:group {"tagName":"main","layout":{"type":"constrained"}} -->
<main class="wp-block-group">
<!-- wp:query {"queryId":1,"query":{"perPage":10,"postType":"post","inherit":true}} -->
<div class="wp-block-query">
<!-- wp:post-template -->
<!-- wp:post-title {"isLink":true} /-->
<!-- wp:post-excerpt /-->
<!-- /wp:post-template -->
</div>
<!-- /wp:query -->
</main>
<!-- /wp:group -->
<!-- wp:template-part {"slug":"footer"} /-->
`,
    [`themes/${slug}/parts/header.html`]: `<!-- wp:group {"layout":{"type":"constrained"}} -->
<div class="wp-block-group">
<!-- wp:site-title /-->
</div>
<!-- /wp:group -->
`,
    [`themes/${slug}/parts/footer.html`]: `<!-- wp:group {"layout":{"type":"constrained"}} -->
<div class="wp-block-group">
<!-- wp:site-tagline /-->
</div>
<!-- /wp:group -->
`,
    [`themes/${slug}/functions.php`]: `<?php
/**
 * ${name} theme functions.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}
`,
  };
}

/** The new project's files, by path under wp-content. */
export function starterFiles(name: string, s: WpSettings): Record<string, string> {
  const files: Record<string, string> = {
    "AGENTS.md": agentsMd(name, s),
    ".gitignore": "/uploads/\n/database/\n/cache/\n/upgrade/\nnode_modules/\n",
  };
  if (s.start === "plugin" && s.slug) Object.assign(files, plugin(name, s.slug));
  if (s.start === "theme" && s.slug) Object.assign(files, theme(name, s.slug));
  return files;
}

/** What the host activates on the first boot. */
export function activationOf(s: WpSettings): { plugin?: string; theme?: string } | undefined {
  if (s.start === "plugin" && s.slug) return { plugin: `${s.slug}/${s.slug}.php` };
  if (s.start === "theme" && s.slug) return { theme: s.slug };
  return undefined;
}

export const startNeedsSlug = (start: WpStart) => start === "plugin" || start === "theme";
