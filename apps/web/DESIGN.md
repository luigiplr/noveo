---
name: Noveo
description: An app builder that runs in the browser tab. A dense, quiet tool people work in for hours.
colors:
  background: "oklch(0.993 0 0)"
  foreground: "oklch(0.2 0.005 260)"
  surface: "oklch(0.978 0.002 260)"
  card: "oklch(1 0 0)"
  popover: "oklch(1 0 0)"
  primary: "oklch(0.22 0.006 260)"
  primary-foreground: "oklch(0.985 0 0)"
  secondary: "oklch(0.965 0.002 260)"
  muted: "oklch(0.965 0.002 260)"
  muted-foreground: "oklch(0.5 0.01 260)"
  accent: "oklch(0.955 0.003 260)"
  border: "oklch(0.915 0.003 260)"
  input: "oklch(0.9 0.004 260)"
  ring: "oklch(0.62 0.15 252)"
  agent: "oklch(0.56 0.19 256)"
  agent-soft: "oklch(0.95 0.03 256)"
  ok: "oklch(0.6 0.14 155)"
  ok-text: "oklch(0.48 0.12 155)"
  warn: "oklch(0.72 0.15 75)"
  warn-text: "oklch(0.52 0.13 65)"
  destructive: "oklch(0.58 0.2 27)"
  term: "oklch(0.99 0 0)"
typography:
  caption:
    fontFamily: "Geist Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 400
  ui:
    fontFamily: "Geist Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
  body:
    fontFamily: "Geist Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
  title:
    fontFamily: "Geist Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 500
    letterSpacing: "-0.025em"
  heading:
    fontFamily: "Geist Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 500
    letterSpacing: "-0.025em"
  code:
    fontFamily: "Geist Mono Variable, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
rounded:
  sm: "5px"
  md: "7px"
  lg: "8px"
  xl: "12px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    rounded: "{rounded.md}"
    height: "32px"
---

# Noveo design system

The app is a dense tool that people work in for hours. It should feel quiet, exact and the same everywhere: neutral greys, one blue for the agent, a small type scale, and one way to build each recurring piece. When a screen needs something new, reach for what is here first. If nothing fits, add it here and use it, rather than styling a one-off in place.

`scripts/design-system.test.mjs` (part of `pnpm test`) checks the rules below that can be checked. The landing page (`src/landing`) is a marketing surface with its own CSS and is not covered.

## Colors

All color comes from tokens in `src/style.css`, defined for light and dark (the frontmatter carries the light values; `.dark` redefines each one). Use them by name (`bg-surface`, `text-muted-foreground`, `border-agent/55`). Don't use Tailwind's palette (`bg-amber-500`) or arbitrary values (`text-[oklch(…)]`). If a color is missing, add a token.

| Token | Use |
|---|---|
| `background`, `foreground` | The page and its text |
| `surface` | Panels, table heads and code headers, one step off the background |
| `card`, `popover` (each with `card-foreground`, `popover-foreground`) | Raised surfaces and their text |
| `muted`, `muted-foreground` | Wells (segmented tracks, skeletons) and secondary text |
| `accent`, `accent-foreground` | Hover and selected rows |
| `border`, `input`, `ring` | Lines, field borders, focus |
| `primary`, `primary-foreground` | The one main button in a view |
| `secondary`, `secondary-foreground` | Secondary buttons and badges |
| `agent`, `agent-soft` | The agent and what it is doing: its cursor, working state, the selected tile. Nothing else is blue |
| `ok`, `warn`, `destructive` | State fills: dots, badges, tints (`bg-warn/10`) |
| `ok-text`, `warn-text` | State as text. The fills are too light to read as text on white |
| `term` | Terminal and code backgrounds |

## Typography

Geist for UI, Geist Mono for code, paths, keys and numbers people copy. Body is 14px.

| Class | Size | Use |
|---|---|---|
| `text-2xs` | 11px | Captions, counts, keyboard hints, group labels |
| `text-xs` | 12px | Hints, secondary lines, small buttons, code in inputs |
| `text-ui` | 13px | The working size: labels, rows, menu items, pane text |
| `text-sm` | 14px | Chat and longer reading |
| `text-title` | 15px | A settings page or dialog section title (`PageHeader`) |
| `text-heading` | 17px | An empty-state or step headline |

Sizes of 20px and up are display moments (welcome, error pages) and may use an arbitrary size. Weights are 400 and 500, with 600 only in chat headings and display. Titles get `tracking-tight`. Use `tabular-nums` for anything that counts up.

## Layout

- **Controls:** `h-8` in forms and dialogs, `h-7` in pane toolbars, `h-6` inside a toolbar group. Inputs default to `h-9`; pass `h-8` in dense rows.
- **Icons:** `size-3.5` in buttons, rows and tiles, `size-4` when standing alone, `size-3` inline in small text. Lucide only.
- **Radius:** `rounded-md` for controls, `rounded-lg` for cards, wells and tiles, `rounded-xl` for chat surfaces, `rounded-full` for dots, avatars and pills.
- **Stacks:** `space-y-1.5` inside a field, `space-y-4` or `space-y-5` between fields, and `border-t pt-5` before a new group on the same page.

## Components

Everything lives in `src/components/ui`. Reach for shadcn first, then the app components built on it, and write a new component only when neither fits.

### shadcn

These come from the shadcn registry (`new-york`, Radix) and stay close to upstream. Local edits only fit them to this system: sizes from the type scale, our tones, a dense app. Each edited file says what changed in a comment at the top.

| Component | Use it for |
|---|---|
| `button` | Every action. `variant` and `size` before `className`. `variant="quiet" size="inline"` is a muted text action (Cancel, Change, Back); `variant="link" size="inline"` an underlined one. Icons default to `size-3.5` |
| `badge` | Short labels: `outline`, `secondary`, and our `ok`, `warn`, `agent`, `muted` |
| `field` | Every labelled control: `Field` › `FieldLabel`, the control, `FieldDescription` or `FieldError`. `FieldGroup` stacks fields; `data-invalid` on `Field` marks an error |
| `input`, `textarea`, `input-group` | Text entry. `input-group` adds buttons or text inside the field. `Input` keeps password managers away, since nothing here is a login |
| `select`, `native-select` | A list of options. `native-select` where the phone's own picker is better |
| `checkbox`, `switch`, `radio-group`, `slider`, `toggle`, `toggle-group` | Choices. A switch applies at once; a checkbox is part of a form |
| `item` | Rows and cards with media, a title, a description and actions |
| `empty` | Nothing here yet. `className="border"` gives the dashed box used in settings lists |
| `skeleton` | A placeholder while something loads, using the app's shimmer |
| `spinner` | Loading inside a control or a row |
| `kbd` | A key or shortcut |
| `dialog` | Every modal. Under 640 px it is a bottom sheet (vaul, shadcn's drawer), and one opened from inside a sheet stacks on it. A nested dialog sits at `z-[80]`, so menus, popovers, selects, context menus and tooltips sit at `z-[90]`, above it. Build with `DialogContent`, `DialogHeader`, `DialogBody` and `DialogFooter`; never import Radix's or vaul's dialog directly |
| `popover`, `tooltip`, `dropdown-menu`, `context-menu`, `command` | Menus and floating panels |
| `tabs`, `separator`, `scroll-area`, `resizable`, `label`, `sonner` | Layout, structure and toasts |
| `table` | Rows of data with a header. It doesn't scroll itself: wrap it, so a `sticky` header works |

To add one, run `pnpm dlx shadcn@4.23.1 add <name>` (use a release at least two weeks old) and review the diff. The registry imports `cn` from `"cn"`, so repoint it to `@/ui/utils`. Never let it overwrite a file listed above without reading `--diff` first.

### App components

These are built from shadcn parts for patterns the app repeats.

| Component | File | Use it for |
|---|---|---|
| `PageHeader`, `SectionTitle` | `page-header.tsx` | The title, description and actions at the top of a settings page, and a group heading inside it |
| `Segmented` | `segmented.tsx` | Two to four choices, all visible, exactly one on. `size="sm"` in toolbars and headers |
| `SecretInput` | `secret-input.tsx` | API keys and tokens: masked, monospace, show/hide (`input-group`) |
| `Tile`, `TileArrow` | `tile.tsx` | A choosable card (an `item` as a button) whose `selected` state uses the agent color. Fill it with `ItemMedia` and `ItemContent` |
| `StatusDot` | `status-dot.tsx` | A 6px state dot: `ok`, `warn`, `error`, `agent`, `muted`, `dirty`. Give it a `label` unless text beside it says the same thing |
| `GridPattern` | `grid-pattern.tsx` | Magic UI's SVG grid, behind the device in the preview. Dashed with `strokeDasharray`, in the border token |
| `TextLink`, `ExternalLink` | `text-link.tsx` | A link in running text, and a quiet "Get a key ↗" that opens a new tab |

### Merging classes

`cn` from `@/ui/utils` is shadcn's `cn` package (clsx and tailwind-merge in one), extended with the type scale so a `className` size replaces a component's default size. Import it from there, never from `"cn"` directly.

## Rules

- One primary button per view. Secondary actions are `outline` or `ghost`.
- Errors sit next to what failed (`FieldError`), name the problem and say what to do. A toast is for something that happened elsewhere or in the background.
- Toasts come from one stack (`Toaster` in `sonner.tsx`, mounted once in `App`): bottom-right, under the tabs on a phone, three at a time. Call `toast()` from sonner, never `toast.custom`. A title alone is a one-line toast; add a `description` and it becomes a card with an icon tile, the buttons under the text and a close button. `toast.success` when something finished, `toast.error` when it failed, `toast.promise` (or `loading` then the same `id`) for background work. An ask passes `askIcon` or `questionIcon` (`src/ui/toastIcons.tsx`). Titles are short and end without a period.
- Hover, focus-visible, disabled, loading and empty states are part of the component, not an extra. Focus is the `ring` token.
- Motion is short and eases out, and stops under `prefers-reduced-motion` unless it carries meaning (a spinner).
- Copy follows AGENTS.md: short and human, labels a few words, no explanations in parentheses.
