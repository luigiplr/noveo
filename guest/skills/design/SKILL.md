---
name: design
description: How to design a new app or page here. The brief, tokens before components, the house rules in DESIGN.md, and a look at 390 px before you finish. Read once for each new app or redesign.
---

# Design

The house rules live in `DESIGN.md` at the app's root, when the project has one (the Next.js starter does). This file gives the order of work and says where to read more.

1. **Brief.** Before any code, write three short lines in chat:
   - what it is, who it is for, and the one thing people do most there (that screen gets the most care);
   - one real product or site it should feel like (Linear, Stripe Docs, Aesop, Things, Arc…), and what you take from it;
   - the palette (one brand colour, neutrals tinted toward it, at most one accent) and the type (one or two installed faces, listed in DESIGN.md).

   Then test the plan against the brief. If it is what you would make for any similar request, change one choice and say which.
2. **Tokens first.** Read DESIGN.md if there is one. Put the palette and fonts in the global stylesheet's `@theme` (`app/globals.css` in Next.js; the project's AGENTS.md names it in other kinds) and the brief in DESIGN.md under "This app" (create it if missing). Components then use only those tokens.
3. **Build** with real content for the subject. The first screen says what it is and for whom.
4. **Look.** Take a screenshot at full width and at 390 px. Fix anything generic or broken, then go through the checklist at the end of DESIGN.md.

## Read more when it applies

| When | Read |
|---|---|
| A landing page, a brand, anything where the look is the point | `~/.factory/skills/frontend-design/SKILL.md` (Anthropic) |
| Marketing copy: headlines, feature text, pricing | `~/.factory/skills/design-taste/SKILL.md`, then its `references/copy-tells.md` |
| A review pass on forms, focus, accessibility, motion, copy | `~/.factory/skills/web-design-guidelines/references/command.md` (Vercel) |

Where those files disagree with DESIGN.md, DESIGN.md wins. It knows what is installed here.
