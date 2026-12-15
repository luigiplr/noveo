---
name: figma
description: Turning a Figma frame (from figma_frame) into the project's own components, layout and tokens. Read after calling figma_frame and before writing code for it.
---

# From a Figma frame to code

`figma_frame` gives you three things: an outline of the frame's layers, the frame's colours matched to the project's tokens, and a PNG render you can see (saved in `design/figma/`). The outline has the exact numbers. The render shows what the whole thing looks like. Use both, and trust the outline's numbers over what you guess from the picture.

## Before you write code

1. Look at the render and name the parts: header, hero, a card list, a form. Each part with its own job becomes a component.
2. Find the repeats. The same `instance` of a component used three times, or rows with the same structure, means one component with props. Instances name their component and variant (`of "Button" (Size=Large, State=Default)`): turn variants into props.
3. Check what the project already has (`list_files`, `components/`, `src/components/`). Use an existing Button, Card or Input before writing a new one, and match its API.
4. Read the project's tokens: the theme in its CSS (`@theme`, `:root`) and `DESIGN.md` if it has one. The figma_frame result says which Figma colour is which token.

## Reading the outline

Each line is one layer: its kind, name, `[id]`, then its size and styles. Indents are nesting.

- `row` / `col` is auto-layout: a flex row or column. `gap 16` is `gap-4`, `pad 24 32` is `py-6 px-8`, `align center/between` is the main axis then the cross axis (`justify-*` / `items-*`). `wrap` is `flex-wrap`. `grid` is CSS grid.
- Sizes are `W×H`: a number is a fixed size in px, `fill` grows to its parent (`flex-1` on the main axis, `self-stretch` or `w-full` across), `hug` fits its content (no width set). Don't copy every fixed width: a fixed-width page frame of 1440 is the desktop canvas, not a `w-[1440px]`.
- `absolute` sits outside the flow: `absolute` with an offset inside a `relative` parent.
- `text` lines give font, size/line height, weight, colour and the words. Use the real words as the copy.
- `graphic` is an icon or illustration. Use a lucide-react icon that matches for icons. For an illustration or photo (`fill image`), keep a placeholder or ask for the asset; don't redraw it in CSS.
- A line ending `… N more inside` was cut to fit. Call `figma_frame` again with that `[id]` as `node_id` to read it in full.

## Writing it

- Mobile first. Figma frames are usually one width: make it responsive yourself, stacking rows into columns under `md`, and check at 400 px.
- Map numbers to the scale. Spacing and radii to the nearest Tailwind step (4 → `1`, 12 → `3`, 24 → `6`), font sizes to `text-*`. Use an arbitrary value only when nothing near fits.
- Colours only from tokens. A matched colour uses its token's class. A colour with no token that appears more than once becomes a new token in the theme, named for its role (`--color-brand`, `--color-muted`), not for its hue.
- Fonts: if the frame's font isn't in the project, add it the project's way (next/font, `@fontsource`), or say which one stands in.
- Semantic HTML: a nav is a `<nav>`, a list of cards is a `<ul>`, a button is a `<button>`. Images get `alt` text.
- Don't ship the render. `design/figma/` is a reference: never import it into the app.

Finish by comparing the preview with the render, section by section, at the frame's width and at 400 px, and fix what differs.
