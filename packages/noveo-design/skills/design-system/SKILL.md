---
name: design-system
description: Bring a design system into the project and keep the work on it. Use when the person gives you a theme, a brand, design tokens, a shadcn or tweakcn theme, a Figma tokens file or a website to match, asks to restyle the app, or when the project's tokens should be checked.
---

# Design systems

The Design systems plugin's tools (`design_*`) do the work. In Noveo's own agent they're named
`noveo_design__design_import` and so on; in Claude Code, Codex and OpenCode they're on the
`design` MCP server; from a shell, `noveo-mcp call design design_import '{"source": "…"}'`.

## Bringing one in

1. Get the system's source as text:
   - A shadcn or tweakcn theme, a Tailwind `@theme` block, or any CSS with custom properties: use it as it is.
   - Design tokens (W3C, Tokens Studio, Style Dictionary): the JSON file.
   - A website: fetch the page with `web_fetch`, find its stylesheet links, fetch the stylesheet that sets the `:root` variables, and pass that CSS.
2. `design_import` with the source and a short name. It says what it found.
3. `design_try_on` with the name: the preview shows it on the app, mapped onto the project's own token names (a theme's `primary` lands on the project's `brand`). Nothing in the project changes. Ask the person how it looks. `design_try_on` with `""` takes it off.
4. Once they agree, `design_apply`. It writes the tokens into `app/globals.css`, font imports into the layout, and a Theme section into `DESIGN.md`.
5. Read the new Theme section in `DESIGN.md`. If it says a font isn't installed, install its `@fontsource` package and import it in the layout.

## Staying on it

- Use the tokens (`bg-brand`, `text-ink`, `border-line`, or the system's own names) and the type and radius scales. No hex values, no Tailwind palette classes (`bg-blue-600`, `text-white`), no arbitrary sizes (`p-[7px]`).
- After you write a file, a note may follow the result listing what's off the system and the token to use. Fix those before moving on. With the plugin's strict setting on, such a write is refused until it uses the tokens.
- `design_audit` checks the whole project. Run it after a restyle and before you finish.
