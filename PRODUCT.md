# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Makers who describe apps: people with an idea, technical or not, who describe a small app, watch it run within minutes, and keep shaping it by talking to the agent. Developers are a secondary audience who also use the terminal, the editor, git and GitHub.

## Product Purpose

Noveo turns a description into a real, running app. An AI agent writes the project and runs it on Linux inside the browser tab, with the live preview beside the chat. Success is a person going from an idea to something running that they can keep changing, export, and deploy, without installing anything or signing up.

## Positioning

Everything runs in the tab: the agent, Linux, the app and its preview. There is no sign-up and no server of Noveo's doing the work; code, chats and keys stay in the browser, and model calls go straight from the tab to the provider the person picks.

## Operating Context

- A desktop or laptop browser tab, often open for hours; phones (from 400 px wide) for checking and small changes.
- The workspace: chat or the fx terminal on one side; Preview, Terminal and Editor on the other; a project menu for switching, importing and exporting.
- Projects of several kinds: Next.js (the default), Vite + React, HTML, Astro, SvelteKit, Nuxt, React Router, and WordPress (plugins, themes, sites, backups, linked live sites).
- People bring their own model: a sign-in to an account they already have, or a pasted key.

## Capabilities and Constraints

- Linux (unkernel) runs in the tab; its CPU is emulated, so heavy work there is several times slower than on a laptop.
- WordPress runs from its own origin (wp.noveo.dev) as PHP in WebAssembly.
- Shared sessions, versions, comments on the preview, and deploys to the person's own hosts.
- The technical rules (network, privacy, pinned versions, infrastructure) live in AGENTS.md and bind all work.
- Open: README.md says Noveo sells no AI credits, while AGENTS.md allows paid plans that sell credits and hosting. Copy must follow whichever is true when it ships.

## Brand Commitments

- Name: Noveo (noveo.dev; vøid.dev and v0id.build redirect to it). The mark is in `apps/web/public/noveo-mark.svg`.
- Voice: short and human. Labels are a few words, with no explanations in parentheses or after colons. Every user-facing string goes through the humanizer, with no AI tells.

## Evidence on Hand

- The README and the landing page (`apps/web/src/landing`) describe the product.
- There are no testimonials, user counts, benchmarks or press: never invent any.

## Product Principles

1. Say only what is true. Copy about privacy, data and billing matches what the code does.
2. The free version is fully featured and never asks anyone to sign up. Paid plans sell conveniences only; no feature hides behind sign-in or payment.
3. The tab is the computer. Prefer doing work in the visitor's browser over any server, and say so plainly.
4. A maker should never need to know the stack to get a result; a developer should never be blocked from reaching it.

## Accessibility & Inclusion

Light and dark themes, layouts from 400 px phones up, full keyboard use, screen reader names on every control, and reduced motion respected (a still frame instead of animation).
