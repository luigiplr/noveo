# Design

## This app

Tally: invoices and payments for small studios. People open it to send an invoice and to see
who hasn't paid. It should feel calm and exact, like a good accounting tool.

## Colour

Tokens in `app/globals.css`: `brand` (a deep blue), `ink`, `muted`, `paper`, `line`. Components
use them (`bg-brand`, `text-ink`, `border-line`), never raw colours.

## Type

Fraunces for headings (`font-display`), Inter Tight for everything else (`font-sans`). Figures
in prices and tables use `tabular-nums`.

## Layout

One container width (`max-w-5xl`, `px-6`). One radius for cards (`rounded-2xl`) and one for
buttons (`rounded-lg`). Plans live in `app/plans.js`; the landing page and the pricing page both
read them.
