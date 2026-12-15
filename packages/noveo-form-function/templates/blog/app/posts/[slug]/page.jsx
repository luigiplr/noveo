import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { posts } from "../../posts";
import ThemeToggle from "../../theme-toggle";

export function generateStaticParams() {
  return posts.map((post) => ({ slug: post.slug }));
}

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const post = posts.find((item) => item.slug === slug);
  if (!post) return {};
  return { title: `${post.title} · Form & Function`, description: post.excerpt };
}

export default async function Story({ params }) {
  const { slug } = await params;
  const post = posts.find((item) => item.slug === slug);
  if (!post) notFound();
  const related = posts.filter((item) => item.slug !== post.slug && item.category === post.category).slice(0, 2);
  return <>
    <header className="border-b border-line"><div className="shell flex h-20 items-center justify-between"><Link href="/" className="display text-2xl font-semibold tracking-[-.04em]">Form <span className="italic text-brand">&</span> Function</Link><div className="flex items-center gap-4"><Link href="/#stories" className="hidden text-xs text-muted sm:block">All stories</Link><ThemeToggle/></div></div></header>
    <main>
      <article>
        <header className="shell max-w-4xl py-14 text-center sm:py-20"><Link href="/#stories" className="inline-flex items-center gap-2 text-xs text-muted hover:text-brand"><ArrowLeft className="size-3.5"/>Back to the journal</Link><div className="mt-8 flex items-center justify-center gap-3 text-[10px] uppercase tracking-wider text-muted"><span className="text-brand">{post.category}</span><span>{post.date}</span><span>{post.readTime}</span></div><h1 className="display mt-6 text-balance text-5xl leading-[1.04] sm:text-7xl">{post.title}</h1><p className="mx-auto mt-6 max-w-2xl text-pretty text-lg leading-8 text-muted">{post.excerpt}</p><div className="mt-7 flex items-center justify-center gap-3 text-xs"><span className="grid size-9 place-items-center rounded-full bg-soft font-semibold text-brand">{post.author.split(" ").map((name)=>name[0]).join("")}</span><span>Written by <strong>{post.author}</strong></span></div></header>
        <div className="shell article-art flex h-72 max-w-5xl items-center justify-center rounded-2xl border border-line sm:h-96"><span className="display relative text-[150px] italic text-brand sm:text-[200px]">{post.number}</span></div>
        <div className="shell article-body max-w-3xl py-14 sm:py-20">{post.body.map((section)=><section key={section.heading}><h2>{section.heading}</h2>{section.paragraphs.map((paragraph)=><p key={paragraph}>{paragraph}</p>)}{section.bullets&&<ul>{section.bullets.map((bullet)=><li key={bullet}>{bullet}</li>)}</ul>}</section>)}<footer className="mt-16 border-t border-line pt-8 font-sans text-sm"><p className="display text-3xl italic">Thanks for reading.</p><p className="mt-3 leading-6 text-muted">Have a different experience or a question about this piece? <a className="text-brand underline" href={`mailto:editors@formandfunction.dev?subject=${encodeURIComponent(post.title)}`}>Write to the editors</a>.</p></footer></div>
      </article>
      {related.length>0&&<section className="border-t border-line bg-card/40"><div className="shell py-14"><p className="eyebrow">Keep reading</p><div className="mt-6 grid gap-5 md:grid-cols-2">{related.map((item)=><Link key={item.slug} href={`/posts/${item.slug}`} className="group rounded-xl border border-line bg-card p-6"><span className="eyebrow">{item.category}</span><h2 className="display mt-3 text-3xl leading-tight group-hover:text-brand">{item.title}</h2><span className="mt-5 flex items-center gap-2 text-xs text-muted">Read the story <ArrowRight className="size-3.5 text-brand"/></span></Link>)}</div></div></section>}
    </main>
    <footer className="border-t border-line"><div className="shell flex flex-col gap-3 py-8 text-xs text-muted sm:flex-row sm:items-center sm:justify-between"><Link href="/" className="display text-xl font-semibold text-ink">Form <span className="italic text-brand">&</span> Function</Link><p>© 2026 · Independent notes on making software</p></div></footer>
  </>;
}
