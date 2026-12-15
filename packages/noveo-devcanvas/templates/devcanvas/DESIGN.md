# DevCanvas design

## Product

DevCanvas is an AI workspace for software teams. The page should feel precise, calm and fast:
more working software, less dashboard theatre. The primary action is starting a project; the
secondary action is seeing the three-step workflow.

## Colour

Use the tokens in `app/globals.css`, not one-off colour values. `canvas` is the page surface,
`panel` is a raised surface, `ink` is primary text, `muted` is secondary text, `line` is a border,
and `accent` is the cyan-blue brand colour. Light and dark values are both defined. Large, soft
accent glows belong only in the hero and final call to action.

## Type

Geist Variable is the interface and display face. Geist Mono Variable is for code, terminal text,
eyebrow labels and small technical annotations. Headings are tight and medium weight, not heavy.
Body copy stays between 14 and 18 px.

## Layout

The main container is `max-w-6xl` with responsive horizontal padding. Sections have generous but
consistent vertical rhythm. Cards use `rounded-2xl`, buttons use `rounded-full`, and product
windows use `rounded-3xl`. Borders do most of the separation; shadows are restrained.

## Components

- One `SectionHeading` supplies the eyebrow, title and introduction for major sections.
- One `Brand` supplies the logo and wordmark.
- `Reveal` adds optional entrance motion and must respect reduced motion.
- Navigation, workflow tabs and pricing periods are real buttons with accessible state.
- FAQs use native `details` elements.
- Testimonials are local data with initial-based avatars; no remote images are required.

All site copy and repeated data live in `app/content.js`. Keep that file as the first place to
customize the brand, plans, customer quotes and frequently asked questions.
