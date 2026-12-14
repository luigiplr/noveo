---
name: wordpress
description: Plugins and block themes for WordPress 7.1 here. How the site runs (Playground in the panel, SQLite, no PHP in Linux), checking code with wp eval, the coding standards that matter (prefixes, escaping, sanitizing, nonces, capabilities), blocks and theme.json, and where to read core's own docs. Read before writing PHP.
---

# WordPress here

The project is the site's `wp-content`: `plugins/`, `themes/`, `mu-plugins/`. The project's `AGENTS.md` names the plugin or theme being built. WordPress itself, its database (SQLite, not MySQL) and uploads live in the preview panel, which runs PHP in WebAssembly on its own origin. Linux has no PHP, web server or database: never install them.

Saved files reach the site within a few seconds and the panel reloads.

## Checking your code

- `wp eval '<php>'` runs PHP with WordPress loaded on the panel's site. Echo what you want to see:
  - `wp eval 'echo get_option("blogname");'`
  - `wp eval 'var_dump( post_type_exists("book") );'`
  - `wp eval 'echo do_shortcode("[my_plugin]");'`
- Longer code: `wp eval-file - <<'PHP'` … `PHP`.
- `wp errors` lists the PHP errors pages printed lately; `wp open /wp-admin/` shows a page; `wp reload` reloads it.
- check_preview with a path opens that page and lists its PHP errors.
- The panel's site has an admin signed in already.

## Core's own docs, for this exact version

The core source is in the panel's site at `/wordpress`. Read a function's docblock straight from it:

```sh
wp eval '$f = new ReflectionFunction("register_block_type"); echo $f->getDocComment(), "\n", $f->getFileName(), ":", $f->getStartLine();'
```

`ReflectionMethod("WP_Query", "__construct")` does the same for a method. Online: `https://developer.wordpress.org/reference/functions/<name>/`, and the block editor handbook under `https://developer.wordpress.org/block-editor/` (these may need the visitor's extension or Relay).

## Standards that matter

- **Prefix** every function, class, option, hook, post type and handle with the plugin's or theme's slug, or put the code in a namespace.
- **Escape on output**, as late as possible: `esc_html`, `esc_attr`, `esc_url`, `wp_kses_post`, and the `esc_html__` family for translated strings.
- **Sanitize on input**: `sanitize_text_field`, `absint`, `sanitize_email`, `wp_unslash` first on `$_POST`.
- **Check who and why** on every change: `current_user_can()` and a nonce (`wp_nonce_field` / `check_admin_referer`, or `permission_callback` on a REST route; never `__return_true` on one that writes).
- **Database**: `$wpdb->prepare()` for every query with a value in it. Prefer the options, post meta and custom post type APIs to custom tables.
- Load scripts and styles with `wp_enqueue_script` / `wp_enqueue_style`, never by printing tags.
- Translatable strings use the plugin's or theme's text domain.
- `if ( ! defined( 'ABSPATH' ) ) exit;` at the top of every PHP file.

## Plugins

- The main file's header names the plugin. Hook in rather than running code at load: `add_action( 'init', … )` for post types, blocks and shortcodes; `admin_menu` for settings pages; `rest_api_init` for routes.
- Settings pages: the Settings API (`register_setting`, `add_settings_section`, `add_settings_field`).
- Activation work (default options, rewrite flush) goes in `register_activation_hook`.

## Block themes and blocks

- A block theme is `style.css` (header), `theme.json` (colors, fonts, spacing, layout, block styles), `templates/*.html` and `parts/*.html` written in block markup, and `patterns/*.php`. Put design in `theme.json` before CSS.
- A block from PHP alone: a `block.json` with `"render": "file:./render.php"`, registered with `register_block_type( __DIR__ . '/build/…' )`. A block with an editor UI needs a JavaScript build (`@wordpress/scripts`); say so before adding one, since it adds a build step.
- Check a template renders: `wp eval 'echo do_blocks( file_get_contents( get_theme_file_path( "templates/index.html" ) ) );'`.

## Shipping it

A plugin or theme is its folder: zipped on its own, it installs on any WordPress site. A project started from the person's live site pushes changes back to it through the Noveo Connect plugin.

## WordPress's own skills

The WordPress project's agent skills are on this disk too (GPL-2.0-or-later, WordPress/agent-skills). Start at `~/.factory/skills/wordpress-router/SKILL.md`, which routes to the rest: `wp-plugin-development`, `wp-block-development`, `wp-block-themes` and `wp-rest-api`.
