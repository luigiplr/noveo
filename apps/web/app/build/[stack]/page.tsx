// noveo.dev/build/<slug>: a page per stack a project can be (src/landing/platforms.ts), each
// prerendered. Its button opens the app with New project and that stack picked (/app?stack=).
import { notFound } from "next/navigation";
import { PlatformPage } from "@/landing/PlatformPage";
import { PLATFORMS, platformBySlug } from "@/landing/platforms";
import { fuller, keywords, openGraph } from "@/seo";

type Params = Promise<{ stack: string }>;

export function generateStaticParams() {
  return PLATFORMS.map((p) => ({ stack: p.slug }));
}

export async function generateMetadata({ params }: { params: Params }) {
  const p = platformBySlug((await params).stack);
  if (!p) return { title: "Noveo" };
  const title = `${p.title} · Noveo`;
  const description = fuller(p.lede, "Free and open source, with no sign-up. Use your own AI model.");
  return { title, description, alternates: { canonical: `/build/${p.slug}` }, keywords: keywords(`${p.name} AI app builder`, `build ${p.name} with AI`, `${p.name} in the browser`, `${p.runtime.name} in the browser`, p.name), openGraph: openGraph(title, description, `/build/${p.slug}`) };
}

export default async function Page({ params }: { params: Params }) {
  const p = platformBySlug((await params).stack);
  if (!p) notFound();
  return <PlatformPage slug={p.slug} />;
}
