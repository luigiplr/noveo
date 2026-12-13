# Design

The aim: it looks made for this product by a good team, not built from a template.
The order of work is in `~/.factory/skills/design/SKILL.md`.

## This app

<!-- Write the brief here before the first component: what it is and for whom, the one
thing people do most, the reference it should feel like, the palette tokens and the fonts. -->

## Colour

- One brand colour, two or three neutrals tinted toward it (not pure grey), at most one accent: five colours in all. Write them as OKLCH tokens in `app/globals.css`, for example `@theme { --color-brand: oklch(…); --color-ink: oklch(…); --color-paper: oklch(…); --color-line: oklch(…); }`. Pick the values for this brief.
- Components use the tokens (`bg-brand`, `text-ink`, `border-line`). No raw `bg-white`, `text-black` or hex values in className.
- Unless the brief asks for them: no purple or violet, no blue-to-purple gradients, no gradient text, glows, glass or blurred blobs. Solid surfaces, with depth from one border or one soft shadow.
- Contrast: 4.5:1 for body text, 3:1 for large text. When you change a background, set its text colour too.
- Dark mode only when asked. If you ship it, check both.

## Type

Fonts are installed and work offline. Import a face once in `app/layout.jsx`, then name it in `@theme`:

```jsx
import "@fontsource-variable/inter-tight";
import "@fontsource-variable/fraunces";
```

```css
@theme {
  --font-sans: "Inter Tight Variable", ui-sans-serif, system-ui, sans-serif;
  --font-display: "Fraunces Variable", ui-serif, Georgia, serif;
}
```

| Package | font-family | Good for |
|---|---|---|
| `@fontsource-variable/geist` | `"Geist Variable"` | neutral UI, tools |
| `@fontsource-variable/geist-mono` | `"Geist Mono Variable"` | code, figures |
| `@fontsource-variable/inter-tight` | `"Inter Tight Variable"` | dense UI, compact headings |
| `@fontsource-variable/instrument-sans` | `"Instrument Sans Variable"` | warm body text |
| `@fontsource-variable/space-grotesk` | `"Space Grotesk Variable"` | technical headings |
| `@fontsource-variable/bricolage-grotesque` | `"Bricolage Grotesque Variable"` | expressive headings |
| `@fontsource-variable/fraunces` | `"Fraunces Variable"` | editorial serif headings |
| `@fontsource/instrument-serif` | `"Instrument Serif"` | display serif, regular weight only (`/400-italic.css` for italic) |

- Two families at most: one with character for headings, one quiet for body (Fraunces with Instrument Sans, Space Grotesk with Inter Tight). Geist alone suits a tool.
- One type scale (12, 14, 16, 20, 24, 32, 48). Body 15 to 16 px with 1.5 line height. Tight tracking on large headings. Lines no longer than about 68 characters.
- `text-balance` on headings, `text-pretty` on paragraphs, `tabular-nums` on figures in tables and prices.
- Use the packages above rather than next/font/google, which downloads at compile time on a slow, emulated machine.

## Layout

- Mobile first, and check at 390 px. One container width with equal left and right edges. Spacing on Tailwind's 4 px scale, with no arbitrary px values. Use `gap`, not `space-*`, and never margins and gap together.
- One radius scale, one button pair (primary and quiet), one card style. Two boxes deep at most.
- An app gets a real shell (nav, header, content): dense but calm. A landing page's first screen says what it is and for whom, with one main action.

## Content and copy

- Real, specific content for the subject: names, prices and dates that fit. No lorem ipsum, no "[Company]", no invented testimonials, logos, user counts or "38% faster" figures.
- Headings name things. Buttons are a verb and an object ("Add expense"). No "Unlock", "Elevate", "Seamless", "Supercharge", no emoji, no exclamation marks.
- Every list has an empty state that says what to do. Every async action has a pending and an error state. Destructive actions ask first or can be undone.

## Images and icons

- Icons from `lucide-react` (installed), at 16, 20 or 24 px with one stroke width: `import { Check } from "lucide-react"`. Never emoji as icons. Use a real brand mark only if you have the file.
- Photos only from the user, saved in `public/images`. Don't hotlink placeholder services or make up Unsplash links; the preview blocks most image hosts. A missing picture beats a fake one, so lead with type, colour and real UI.
- No hand-drawn SVG illustrations or maps.
- Every `<img>` or `<Image>` has `alt` (empty when decorative) and a width and height or an aspect ratio.

## Interaction and accessibility

- Visible focus rings (`focus-visible:ring-2`). Touch targets at least 40 px. A visible label on every field, not just a placeholder. Enter submits a form, Escape closes a dialog.
- Motion: 150 to 250 ms ease-out on hover and press. Nothing fades in on scroll. Respect `prefers-reduced-motion`.
- Semantic HTML: header, nav, main and footer, one h1, headings in order, and `<button>` for actions.

## Before you finish

Look at 390 px and at full width, then check: one system (radius, buttons, cards), no raw colours, no slop words, every state reachable, nothing overflowing sideways.
