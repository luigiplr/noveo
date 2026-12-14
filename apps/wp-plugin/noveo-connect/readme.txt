=== Noveo Connect ===
Contributors: noveo
Tags: development, deployment, backup, export, editor
Requires at least: 6.0
Tested up to: 6.7
Requires PHP: 7.4
Stable tag: 1.0.1
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Link your site to Noveo, a coding app that runs in your browser. Copy the site in, work on a plugin or theme, and send it back.

== Description ==

Noveo runs entirely in your browser. With this plugin, Noveo in a browser you approve can:

* download a copy of the site: wp-content, the database, and uploads if you ask for them
* replace the folder of one plugin or theme with the version you changed in Noveo
* roll that folder back to an earlier backup

Nothing passes through a Noveo server. Your browser talks to your site directly.

Before every change, the plugin zips the folder as it was into `wp-content/noveo-backups`.

= Linking a browser =

Start from Noveo: it opens Tools > Noveo on your site and asks you to allow it. Only an administrator can allow it. The plugin keeps a hash of each browser's key, never the key itself. Tools > Noveo lists the linked browsers, and Revoke unlinks one at once.

= What a linked browser can do =

A linked browser acts as the administrator who approved it. It can read the whole database, including user accounts, and it can run any code it puts in a plugin or theme. Link only browsers you trust, and revoke the ones you no longer use.

== Frequently Asked Questions ==

= Does my site's data go to Noveo? =

No. Noveo has no server that sees your site. Requests go from your browser to your site.

= Which addresses can use the API? =

Only https://noveo.dev and Noveo's local development server, and only with a key from a browser you linked.

= Where are backups kept? =

In `wp-content/noveo-backups`, with an index.php and an .htaccess that denies web access. On servers that ignore .htaccess, such as nginx, deny that folder in your server configuration. Backup names carry a random part so they can't be guessed.

== Changelog ==

= 1.0.1 =
* Pulling a copy of the site works again: the files export loads what it needs from wp-admin.
* Backup names carry a longer random part.

= 1.0.0 =
* First release.
