# Notes: Next.js 16 and Tailwind v4

The traps that break most often. When an API isn't here, read its page in
`node_modules/next/dist/docs/01-app/` (see `~/.factory/skills/nextjs/SKILL.md`).

## Next.js 16

- `params` and `searchParams` (in pages, layouts, route handlers and generateMetadata), `cookies()`, `headers()` and `draftMode()` return Promises: `const { id } = await params`.
- Middleware is now `proxy.js`, exporting `function proxy`. Turbopack is the default bundler.
- Put "use client" only on the leaves that need state, effects or browser APIs. Pages stay server components and pass data down. Don't fetch in useEffect when a server component can do it.
- Mutations: server actions ("use server") with `useActionState` and `useFormStatus` for the pending state, then `revalidatePath` after the write. `revalidateTag(tag, "max")` takes a profile now; a bare `revalidateTag(tag)` is deprecated (use `updateTag` in a server action).
- Route handlers: `app/api/x/route.js` exports `GET` or `POST` and returns `Response.json(…)`.
- Metadata: export `metadata` (title, description) from each page, written from the brief.
- Env: server code reads `process.env.X` from `.env.local`. Client code sees only `NEXT_PUBLIC_X`.
- JSX text: escape apostrophes (`{"We'd"}` or `&apos;`) and literal `<`, `>`, `{` and `}`.
- Fonts: `next/font/google` downloads at compile time and fails here with no network. Import the installed `@fontsource` packages (DESIGN.md, Type).

## Tailwind v4

- There is no tailwind.config.js. Tokens live in `app/globals.css`, in `@theme`, or in `@theme inline` when they map CSS variables. Dark mode by class: `@custom-variant dark (&:where(.dark, .dark *));`.
- Renamed: `shadow-sm` is now `shadow-xs`, `shadow` is `shadow-sm`, `rounded-sm` is `rounded-xs`, `rounded` is `rounded-sm`, `blur-sm` is `blur-xs`, `outline-none` is `outline-hidden`, and `ring` is `ring-3` (a bare `ring` is 1 px). `bg-opacity-*` is gone (write `bg-black/50`). `flex-shrink` is `shrink`.
- The default border colour is `currentColor`, so give `border` a colour (`border-line`).
- CSS variables in classes: `bg-(--brand)`, not `bg-[--brand]`.
- Custom utilities: `@utility name { … }`. `@apply` inside a CSS module needs `@reference "../app/globals.css";` first.
