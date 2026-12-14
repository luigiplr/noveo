---
name: design-taste
description: The rules from tasteskill 2.5.1 (design-taste-frontend by Leonxlnx, MIT) that still hold without its kit, scripts and browser gate. For landing pages, company sites and marketing copy.
---

# Taste rules

Adapted from tasteskill 2.5.1 (`design-taste-frontend`, MIT, © 2026 Leonxlnx; see LICENSE). The original deals palettes, heroes and moments with Node scripts and checks pages in headless Chrome. None of that runs here, so this keeps the rules and drops the machinery. `references/copy-tells.md` is the original file, unchanged. Its `[copy-…]` ids name checks in a linter that isn't installed here; read them as labels.

## The page

- Say plainly what is sold and to whom on the first screen, with one hard fact from the brief (a price, a limit, a date). The hero stands alone on that screen with its main button inside it.
- Each section holds one idea and starts with its heading. A heading names a thing; a button is a verb and an object ("Start a trial", "Compare plans").
- Equal left and right edges. Every block sits on the container's lines or the grid's columns. Nothing scrolls sideways at 390 px.
- One system: one button pair, one card style, one radius scale, one link look. Two boxes deep at most.
- Show the real thing. A software product shows its own UI as live HTML (a real table, a real form), never a generic dashboard or floating fragments.

## Motion

- The hero can enter once on load. Buttons answer hover and press; a linked card may lift 2 px.
- Nothing fades in on scroll, no parallax on text, no tilt, carousels or timed tabs.
- Anything that moves for more than 5 s gets a pause control. Under `prefers-reduced-motion` everything rests and nothing stays hidden.

## Never

- Invented reviews, quotes, customer logos, user counts or figures ("38% faster", "10,000 teams").
- A strip of three or four figures under the hero unless each is a plain fact from the brief.
- Violet or lavender in the page's own colours, purple-to-blue gradients, glows or blurred blobs as decoration.
- A drawn imitation of a real logo. Stock photos passed off as the client's product or people.
- Captions under pictures that explain or apologise for them.

## Copy

Read `references/copy-tells.md` before writing marketing copy. The short version: no stock lines ("Unlock the power of", "Ready to transform…?"), no slop words (seamless, elevate, powerful, robust), no virtue words about yourself (honest, thoughtful, simply), no "X. Y." two-fragment headings more than once, no dry one-line closer at the end of each paragraph, and no detail invented to sound specific.
